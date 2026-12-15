import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { MIGRATIONS } from '@/data/db/migrations';
import { runMigrations } from '@/data/db/migrator';

const HARNESS_KEY = Symbol.for('bloom.tests.backup.integration.harness');

export interface FsOperationRecord {
  op: 'move' | 'copy' | 'delete' | 'write';
  kind: 'file' | 'directory';
  source: string;
  target?: string;
}

export interface BackupTestHarness {
  rootDir: string;
  documentDir: string;
  cacheDir: string;
  dbPath: string;
  kvPath: string;
  db: DatabaseSync;
  nowMs: number;
  todayStr: string;
  dayEndHour: number;
  fsOps: FsOperationRecord[];
  onBeforeMove?: (sourcePath: string, targetPath: string, kind: 'file' | 'directory') => void;
  onBeforeDelete?: (targetPath: string, kind: 'file' | 'directory') => void;
  onBeforeWrite?: (targetPath: string, bytes: Uint8Array | string) => void;
  onBeforeSql?: (kind: 'exec' | 'run', sql: string) => void;
  onBeforeKvWrite?: (key: string, value: string) => void;
}

function getHarnessStore(): { current: BackupTestHarness | null } {
  const g = globalThis as Record<symbol, { current: BackupTestHarness | null } | undefined>;
  if (!g[HARNESS_KEY]) {
    g[HARNESS_KEY] = { current: null };
  }
  return g[HARNESS_KEY]!;
}

export function getActiveHarness(): BackupTestHarness {
  const harness = getHarnessStore().current;
  if (!harness) {
    throw new Error('BackupTestHarness is not initialized. Call initBackupTestHarness() first.');
  }
  return harness;
}

function stripFileScheme(raw: string): string {
  if (raw.startsWith('file://')) {
    return decodeURIComponent(raw.slice('file://'.length));
  }
  return raw;
}

export function toFileUri(fsPath: string, isDirectory: boolean): string {
  const resolved = path.resolve(fsPath);
  const encoded = resolved.split('/').map(encodeURIComponent).join('/');
  return isDirectory ? `file://${encoded.endsWith('/') ? encoded : `${encoded}/`}` : `file://${encoded}`;
}

function resolveParts(uris: readonly (string | NodeFile | NodeDirectory)[]): string {
  if (uris.length === 0) {
    throw new Error('At least one path segment is required');
  }
  const parts = uris.map((part) => {
    if (typeof part === 'string') return stripFileScheme(part);
    return part.fsPath;
  });
  return path.resolve(...parts);
}

function validateSingleSegment(name: string): void {
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
    throw new Error(`Invalid child name: ${name}`);
  }
}

function directoryByteSize(dirPath: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const childPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += directoryByteSize(childPath);
    else if (entry.isFile()) total += fs.statSync(childPath).size;
  }
  return total;
}

export class NodeDirectory {
  private _fsPath: string;
  private _uri: string;

  constructor(...uris: (string | NodeFile | NodeDirectory)[]) {
    this._fsPath = resolveParts(uris);
    this._uri = toFileUri(this._fsPath, true);
    this.validatePath();
  }

  get uri(): string {
    return this._uri;
  }

  get fsPath(): string {
    return this._fsPath;
  }

  get name(): string {
    return path.basename(this._fsPath);
  }

  get parentDirectory(): NodeDirectory {
    return new NodeDirectory(path.dirname(this._fsPath));
  }

  get exists(): boolean {
    try {
      return fs.statSync(this._fsPath).isDirectory();
    } catch {
      return false;
    }
  }

  get size(): number | null {
    if (!this.exists) return null;
    return directoryByteSize(this._fsPath);
  }

  validatePath(): void {
    try {
      if (fs.existsSync(this._fsPath) && !fs.statSync(this._fsPath).isDirectory()) {
        throw new Error(`Path exists as a file, not a directory: ${this._fsPath}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  }

  create(options?: { intermediates?: boolean; idempotent?: boolean; overwrite?: boolean }): void {
    if (fs.existsSync(this._fsPath)) {
      if (!fs.statSync(this._fsPath).isDirectory()) {
        throw new Error(`Cannot create directory; file exists at ${this._fsPath}`);
      }
      if (options?.idempotent || options?.overwrite) return;
      throw new Error(`Directory already exists: ${this._fsPath}`);
    }
    const parent = path.dirname(this._fsPath);
    if (!options?.intermediates && !fs.existsSync(parent)) {
      throw new Error(`Parent directory does not exist: ${parent}`);
    }
    fs.mkdirSync(this._fsPath, { recursive: Boolean(options?.intermediates) });
  }

  createDirectory(name: string): NodeDirectory {
    validateSingleSegment(name);
    const dir = new NodeDirectory(this._fsPath, name);
    dir.create();
    return dir;
  }

  createFile(name: string, _mimeType: string | null = null): NodeFile {
    validateSingleSegment(name);
    const file = new NodeFile(this._fsPath, name);
    file.create();
    return file;
  }

  delete(): void {
    if (!fs.existsSync(this._fsPath)) {
      throw new Error(`Unable to delete non-existent directory: ${this._fsPath}`);
    }
    const harness = getActiveHarness();
    harness.onBeforeDelete?.(this._fsPath, 'directory');
    harness.fsOps.push({ op: 'delete', kind: 'directory', source: this._fsPath });
    fs.rmSync(this._fsPath, { recursive: true, force: false });
  }

  list(): (NodeDirectory | NodeFile)[] {
    if (!this.exists) {
      throw new Error(`Cannot list non-existent directory: ${this._fsPath}`);
    }
    return fs.readdirSync(this._fsPath, { withFileTypes: true }).map((entry) => {
      if (entry.isDirectory()) return new NodeDirectory(this._fsPath, entry.name);
      return new NodeFile(this._fsPath, entry.name);
    });
  }

  info(): { exists: boolean; uri: string; size?: number; files?: string[] } {
    if (!this.exists) {
      return { exists: false, uri: this._uri };
    }
    return {
      exists: true,
      uri: this._uri,
      size: directoryByteSize(this._fsPath),
      files: fs.readdirSync(this._fsPath),
    };
  }

  private resolveTarget(destination: NodeDirectory | NodeFile): string {
    if (!(destination instanceof NodeDirectory)) {
      throw new Error('CopyOrMoveDirectoryToFileException');
    }
    // 复现 expo-file-system 原生行为：目标目录已存在时嵌套到 destination/<srcName>
    if (destination.exists) {
      return path.join(destination.fsPath, path.basename(this._fsPath));
    }
    const parent = path.dirname(destination.fsPath);
    if (!fs.existsSync(parent)) {
      throw new Error(`Destination parent directory does not exist: ${parent}`);
    }
    return destination.fsPath;
  }

  moveSync(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): void {
    if (!this.exists) {
      throw new Error(`Source directory does not exist: ${this._fsPath}`);
    }
    const targetPath = this.resolveTarget(destination);
    if (fs.existsSync(targetPath)) {
      if (options?.overwrite) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      } else {
        throw new Error(`Destination already exists: ${targetPath}`);
      }
    }
    const harness = getActiveHarness();
    harness.onBeforeMove?.(this._fsPath, targetPath, 'directory');
    harness.fsOps.push({ op: 'move', kind: 'directory', source: this._fsPath, target: targetPath });
    fs.renameSync(this._fsPath, targetPath);
    // 复现 expo-file-system 原生行为：move 后原 Directory 实例的 uri 指向新位置
    this._fsPath = path.resolve(targetPath);
    this._uri = toFileUri(this._fsPath, true);
  }

  async move(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): Promise<void> {
    this.moveSync(destination, options);
  }

  copySync(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): void {
    if (!this.exists) {
      throw new Error(`Source directory does not exist: ${this._fsPath}`);
    }
    const targetPath = this.resolveTarget(destination);
    if (fs.existsSync(targetPath)) {
      if (options?.overwrite) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      } else {
        throw new Error(`Destination already exists: ${targetPath}`);
      }
    }
    const harness = getActiveHarness();
    harness.fsOps.push({ op: 'copy', kind: 'directory', source: this._fsPath, target: targetPath });
    fs.cpSync(this._fsPath, targetPath, { recursive: true });
  }

  async copy(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): Promise<void> {
    this.copySync(destination, options);
  }

  rename(newName: string): void {
    validateSingleSegment(newName);
    if (!this.exists) {
      throw new Error(`Source directory does not exist: ${this._fsPath}`);
    }
    const targetPath = path.join(path.dirname(this._fsPath), newName);
    if (fs.existsSync(targetPath)) {
      throw new Error(`Destination already exists: ${targetPath}`);
    }
    const harness = getActiveHarness();
    harness.onBeforeMove?.(this._fsPath, targetPath, 'directory');
    harness.fsOps.push({ op: 'move', kind: 'directory', source: this._fsPath, target: targetPath });
    fs.renameSync(this._fsPath, targetPath);
    this._fsPath = path.resolve(targetPath);
    this._uri = toFileUri(this._fsPath, true);
  }
}

export class NodeFile {
  private _fsPath: string;
  private _uri: string;

  constructor(...uris: (string | NodeFile | NodeDirectory)[]) {
    this._fsPath = resolveParts(uris);
    this._uri = toFileUri(this._fsPath, false);
    this.validatePath();
  }

  get uri(): string {
    return this._uri;
  }

  get fsPath(): string {
    return this._fsPath;
  }

  get name(): string {
    return path.basename(this._fsPath);
  }

  get extension(): string {
    return path.extname(this._fsPath);
  }

  get parentDirectory(): NodeDirectory {
    return new NodeDirectory(path.dirname(this._fsPath));
  }

  get exists(): boolean {
    try {
      return fs.statSync(this._fsPath).isFile();
    } catch {
      return false;
    }
  }

  get size(): number {
    if (!this.exists) return 0;
    return fs.statSync(this._fsPath).size;
  }

  validatePath(): void {
    try {
      if (fs.existsSync(this._fsPath) && fs.statSync(this._fsPath).isDirectory()) {
        throw new Error(`Path exists as a directory, not a file: ${this._fsPath}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  }

  create(options?: { intermediates?: boolean; overwrite?: boolean }): void {
    if (fs.existsSync(this._fsPath)) {
      if (fs.statSync(this._fsPath).isDirectory()) {
        throw new Error(`Cannot create file; directory exists at ${this._fsPath}`);
      }
      if (!options?.overwrite) {
        throw new Error(`File already exists: ${this._fsPath}`);
      }
    }
    const parent = path.dirname(this._fsPath);
    if (options?.intermediates) {
      fs.mkdirSync(parent, { recursive: true });
    } else if (!fs.existsSync(parent)) {
      throw new Error(`Parent directory does not exist: ${parent}`);
    }
    fs.writeFileSync(this._fsPath, new Uint8Array());
  }

  writeSync(content: string | Uint8Array | ArrayBuffer, options?: { append?: boolean }): void {
    const parent = path.dirname(this._fsPath);
    if (!fs.existsSync(parent)) {
      throw new Error(`Parent directory does not exist: ${parent}`);
    }
    const data =
      typeof content === 'string' ? content : content instanceof Uint8Array ? content : new Uint8Array(content);
    const harness = getActiveHarness();
    harness.onBeforeWrite?.(this._fsPath, data);
    harness.fsOps.push({ op: 'write', kind: 'file', source: this._fsPath });
    if (options?.append) {
      fs.appendFileSync(this._fsPath, data);
    } else {
      fs.writeFileSync(this._fsPath, data);
    }
  }

  async write(content: string | Uint8Array | ArrayBuffer, options?: { append?: boolean }): Promise<void> {
    this.writeSync(content, options);
  }

  bytesSync(): Uint8Array {
    if (!this.exists) {
      throw new Error(`File does not exist: ${this._fsPath}`);
    }
    return new Uint8Array(fs.readFileSync(this._fsPath));
  }

  async bytes(): Promise<Uint8Array> {
    return this.bytesSync();
  }

  textSync(): string {
    if (!this.exists) {
      throw new Error(`File does not exist: ${this._fsPath}`);
    }
    return fs.readFileSync(this._fsPath, 'utf8');
  }

  async text(): Promise<string> {
    return this.textSync();
  }

  delete(): void {
    if (!this.exists) {
      throw new Error(`File does not exist: ${this._fsPath}`);
    }
    const harness = getActiveHarness();
    harness.onBeforeDelete?.(this._fsPath, 'file');
    harness.fsOps.push({ op: 'delete', kind: 'file', source: this._fsPath });
    fs.unlinkSync(this._fsPath);
  }

  info(): { exists: boolean; uri: string; size: number } {
    return {
      exists: this.exists,
      uri: this._uri,
      size: this.size,
    };
  }

  private resolveTarget(destination: NodeDirectory | NodeFile): string {
    if (destination instanceof NodeDirectory) {
      if (!destination.exists) {
        throw new Error(`Destination directory does not exist: ${destination.fsPath}`);
      }
      return path.join(destination.fsPath, path.basename(this._fsPath));
    }
    const parent = path.dirname(destination.fsPath);
    if (!fs.existsSync(parent)) {
      throw new Error(`Destination parent directory does not exist: ${parent}`);
    }
    return destination.fsPath;
  }

  moveSync(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): void {
    if (!this.exists) {
      throw new Error(`Source file does not exist: ${this._fsPath}`);
    }
    const targetPath = this.resolveTarget(destination);
    if (fs.existsSync(targetPath)) {
      if (options?.overwrite) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      } else {
        throw new Error(`Destination file already exists: ${targetPath}`);
      }
    }
    const harness = getActiveHarness();
    harness.onBeforeMove?.(this._fsPath, targetPath, 'file');
    harness.fsOps.push({ op: 'move', kind: 'file', source: this._fsPath, target: targetPath });
    fs.renameSync(this._fsPath, targetPath);
    this._fsPath = path.resolve(targetPath);
    this._uri = toFileUri(this._fsPath, false);
  }

  async move(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): Promise<void> {
    this.moveSync(destination, options);
  }

  copySync(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): void {
    if (!this.exists) {
      throw new Error(`Source file does not exist: ${this._fsPath}`);
    }
    const targetPath = this.resolveTarget(destination);
    if (fs.existsSync(targetPath)) {
      if (options?.overwrite) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      } else {
        throw new Error(`Destination file already exists: ${targetPath}`);
      }
    }
    const harness = getActiveHarness();
    harness.fsOps.push({ op: 'copy', kind: 'file', source: this._fsPath, target: targetPath });
    fs.copyFileSync(this._fsPath, targetPath);
  }

  async copy(destination: NodeDirectory | NodeFile, options?: { overwrite?: boolean }): Promise<void> {
    this.copySync(destination, options);
  }

  rename(newName: string): void {
    validateSingleSegment(newName);
    if (!this.exists) {
      throw new Error(`Source file does not exist: ${this._fsPath}`);
    }
    const targetPath = path.join(path.dirname(this._fsPath), newName);
    if (fs.existsSync(targetPath)) {
      throw new Error(`Destination file already exists: ${targetPath}`);
    }
    const harness = getActiveHarness();
    harness.onBeforeMove?.(this._fsPath, targetPath, 'file');
    harness.fsOps.push({ op: 'move', kind: 'file', source: this._fsPath, target: targetPath });
    fs.renameSync(this._fsPath, targetPath);
    this._fsPath = path.resolve(targetPath);
    this._uri = toFileUri(this._fsPath, false);
  }
}

export const NodePaths = {
  get document(): NodeDirectory {
    return new NodeDirectory(getActiveHarness().documentDir);
  },
  get cache(): NodeDirectory {
    return new NodeDirectory(getActiveHarness().cacheDir);
  },
  join(...uris: (string | NodeFile | NodeDirectory)[]): string {
    return resolveParts(uris);
  },
  dirname(uri: string): string {
    return toFileUri(path.dirname(stripFileScheme(uri)), true);
  },
  basename(uri: string): string {
    return path.basename(stripFileScheme(uri));
  },
  extname(uri: string): string {
    return path.extname(stripFileScheme(uri));
  },
};

export function createExpoFileSystemModuleMock() {
  return {
    Directory: NodeDirectory,
    File: NodeFile,
    Paths: NodePaths,
  };
}

function readKvStore(kvPath: string): Record<string, string> {
  if (!fs.existsSync(kvPath)) return {};
  return JSON.parse(fs.readFileSync(kvPath, 'utf8')) as Record<string, string>;
}

function writeKvStore(kvPath: string, data: Record<string, string>): void {
  fs.writeFileSync(kvPath, JSON.stringify(data, null, 2), 'utf8');
}

export function createKvMock() {
  return {
    kv: {
      getString(key: string): string | null {
        const store = readKvStore(getActiveHarness().kvPath);
        return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
      },
      setString(key: string, value: string): void {
        const harness = getActiveHarness();
        harness.onBeforeKvWrite?.(key, value);
        const store = readKvStore(harness.kvPath);
        store[key] = value;
        writeKvStore(harness.kvPath, store);
      },
      getJSON<T>(key: string): T | null {
        const store = readKvStore(getActiveHarness().kvPath);
        if (!Object.prototype.hasOwnProperty.call(store, key)) return null;
        try {
          return JSON.parse(store[key]) as T;
        } catch {
          return null;
        }
      },
      setJSON(key: string, value: unknown): void {
        const harness = getActiveHarness();
        const serialized = JSON.stringify(value);
        harness.onBeforeKvWrite?.(key, serialized);
        const store = readKvStore(harness.kvPath);
        store[key] = serialized;
        writeKvStore(harness.kvPath, store);
      },
      remove(key: string): void {
        const kvPath = getActiveHarness().kvPath;
        const store = readKvStore(kvPath);
        delete store[key];
        writeKvStore(kvPath, store);
      },
    },
  };
}

export function createDbClientMock() {
  return {
    getDatabase: () => ({
      execSync: (sql: string) => {
        const harness = getActiveHarness();
        harness.onBeforeSql?.('exec', sql);
        harness.db.exec(sql);
      },
      runSync: (sql: string, params: SQLInputValue[] = []) => {
        const harness = getActiveHarness();
        harness.onBeforeSql?.('run', sql);
        return harness.db.prepare(sql).run(...params);
      },
      getFirstSync: <T>(sql: string, params: SQLInputValue[] = []): T | null =>
        (getActiveHarness()
          .db.prepare(sql)
          .get(...params) as T | undefined) ?? null,
      getAllSync: <T>(sql: string, params: SQLInputValue[] = []): T[] =>
        getActiveHarness()
          .db.prepare(sql)
          .all(...params) as T[],
      withTransactionSync: (task: () => void) => {
        const db = getActiveHarness().db;
        db.exec('BEGIN IMMEDIATE');
        try {
          task();
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      },
    }),
  };
}

export function createClockMock() {
  return {
    clock: {
      now: () => getActiveHarness().nowMs,
      systemNow: () => getActiveHarness().nowMs,
      today: () => getActiveHarness().todayStr,
      get dayEndHour() {
        return getActiveHarness().dayEndHour;
      },
      setDayEndHour: (hour: number) => {
        getActiveHarness().dayEndHour = hour;
      },
      subscribe: () => () => undefined,
    },
  };
}

function openMigratedDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const adapter = {
    execSync: (sql: string) => db.exec(sql),
    getFirstSync: <T>(sql: string): T | null => (db.prepare(sql).get() as T | undefined) ?? null,
    withTransactionSync: (task: () => void) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        task();
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
  runMigrations(adapter, MIGRATIONS);
  return db;
}

export function initBackupTestHarness(): BackupTestHarness {
  disposeBackupTestHarness();
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-backup-it-'));
  const documentDir = path.join(rootDir, 'document');
  const cacheDir = path.join(rootDir, 'cache');
  const dbPath = path.join(rootDir, 'bloom-next.db');
  const kvPath = path.join(rootDir, 'kv.json');
  fs.mkdirSync(documentDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(kvPath, '{}', 'utf8');
  const db = openMigratedDb(dbPath);
  const harness: BackupTestHarness = {
    rootDir,
    documentDir,
    cacheDir,
    dbPath,
    kvPath,
    db,
    nowMs: 1_765_700_000_000,
    todayStr: '2026-12-14',
    dayEndHour: 0,
    fsOps: [],
  };
  getHarnessStore().current = harness;
  return harness;
}

export function disposeBackupTestHarness(): void {
  const store = getHarnessStore();
  const existing = store.current;
  if (!existing) return;
  store.current = null;
  try {
    existing.db.close();
  } catch {
    // 忽略已关闭句柄
  }
  fs.rmSync(existing.rootDir, { recursive: true, force: true });
}

export interface DiskSnapshot {
  snapshotDir: string;
}

/** 抓取当前磁盘上的完整状态（SQLite 数据库及 WAL + 文档目录 + 缓存目录 + kv.json），用于模拟断电/强杀崩溃现场 */
export function captureDiskSnapshot(harness: BackupTestHarness): DiskSnapshot {
  try {
    harness.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // 事务进行中时 wal_checkpoint 会报 locked，改由复制 db + wal + shm 保留现场
  }
  const snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-backup-snap-'));
  fs.cpSync(harness.documentDir, path.join(snapshotDir, 'document'), { recursive: true });
  fs.cpSync(harness.cacheDir, path.join(snapshotDir, 'cache'), { recursive: true });
  fs.copyFileSync(harness.kvPath, path.join(snapshotDir, 'kv.json'));
  for (const suffix of ['', '-wal', '-shm']) {
    const src = `${harness.dbPath}${suffix}`;
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(snapshotDir, `bloom-next.db${suffix}`));
    }
  }
  return { snapshotDir };
}

/** 用崩溃快照覆盖当前磁盘状态，清除故障钩子并重启 SQLite 与 Jest 模块缓存，模拟 App 重启 */
export function restoreCrashSnapshotAndRestart(
  harness: BackupTestHarness,
  snapshot: DiskSnapshot,
  resetModulesFn: () => void,
): void {
  harness.onBeforeMove = undefined;
  harness.onBeforeDelete = undefined;
  harness.onBeforeWrite = undefined;
  harness.onBeforeSql = undefined;
  harness.onBeforeKvWrite = undefined;
  try {
    harness.db.close();
  } catch {
    // ignore
  }
  fs.rmSync(harness.documentDir, { recursive: true, force: true });
  fs.rmSync(harness.cacheDir, { recursive: true, force: true });
  for (const suffix of ['', '-wal', '-shm']) {
    const candidate = `${harness.dbPath}${suffix}`;
    if (fs.existsSync(candidate)) fs.rmSync(candidate, { force: true });
  }
  fs.cpSync(path.join(snapshot.snapshotDir, 'document'), harness.documentDir, { recursive: true });
  fs.cpSync(path.join(snapshot.snapshotDir, 'cache'), harness.cacheDir, { recursive: true });
  fs.copyFileSync(path.join(snapshot.snapshotDir, 'kv.json'), harness.kvPath);
  for (const suffix of ['', '-wal', '-shm']) {
    const snapFile = path.join(snapshot.snapshotDir, `bloom-next.db${suffix}`);
    if (fs.existsSync(snapFile)) {
      fs.copyFileSync(snapFile, `${harness.dbPath}${suffix}`);
    }
  }
  fs.rmSync(snapshot.snapshotDir, { recursive: true, force: true });

  harness.db = openMigratedDb(harness.dbPath);
  resetModulesFn();
}

/** 纯粹模拟进程重启（关闭并重开 SQLite + 清空 Jest 模块缓存），保留当前磁盘上的全部数据与状态 */
export function restartRuntime(harness: BackupTestHarness, resetModulesFn: () => void): void {
  harness.onBeforeMove = undefined;
  harness.onBeforeDelete = undefined;
  harness.onBeforeWrite = undefined;
  harness.onBeforeSql = undefined;
  harness.onBeforeKvWrite = undefined;
  harness.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  harness.db.close();
  harness.db = openMigratedDb(harness.dbPath);
  resetModulesFn();
}
