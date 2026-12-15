/**
 * 备份文件的读写、选择和分享。界面层不直接碰文件系统。
 */
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { clock } from './clock';

export interface StoredFile {
  name: string;
  uri: string;
  size: number;
}

export interface DirectoryEntries {
  files: string[];
  hasSubdirectories: boolean;
}

function uniqueTag(): string {
  return `${clock.systemNow()}-${Math.random().toString(36).slice(2, 8)}`;
}

function backups(): Directory {
  const dir = new Directory(Paths.document, 'next-backups');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function mediaRoot(): Directory {
  const dir = new Directory(Paths.document, 'next-media');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function restoreRoot(): Directory {
  const dir = new Directory(Paths.document, 'next-restore');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** 每次重新构造目录对象：expo-file-system moveSync 会改写原实例 uri */
function moodDir(): Directory {
  return new Directory(Paths.document, 'next-media', 'mood');
}

function stagingDir(restoreId: string): Directory {
  return new Directory(Paths.document, 'next-media', `.restore-${restoreId}`);
}

function previousDir(restoreId: string): Directory {
  return new Directory(Paths.document, 'next-media', `.previous-${restoreId}`);
}

function discardDir(restoreId: string): Directory {
  return new Directory(Paths.document, 'next-media', `.discard-${restoreId}`);
}

function journalFile(): File {
  return new File(Paths.document, 'next-restore', 'journal.json');
}

function phaseMarkerFile(restoreId: string, phase: string): File {
  return new File(Paths.document, 'next-restore', `phase-${restoreId}-${phase}.flag`);
}

function rollbackFile(restoreId: string): File {
  return new File(Paths.document, 'next-restore', `rollback-${restoreId}.json`);
}

function listDirEntries(dir: Directory): DirectoryEntries {
  if (!dir.exists) return { files: [], hasSubdirectories: false };
  const entries: string[] = [];
  let hasSubdirectories = false;
  for (const entry of dir.list()) {
    if (entry instanceof Directory) {
      hasSubdirectories = true;
    } else {
      entries.push(entry.name);
    }
  }
  return { files: entries, hasSubdirectories };
}

function writeAtomicText(dir: Directory, target: File, content: string, tempPrefix: string): void {
  const temp = new File(dir, `.tmp-${tempPrefix}-${uniqueTag()}.json`);
  try {
    temp.create({ intermediates: true, overwrite: true });
    temp.writeSync(content);
    temp.moveSync(target, { overwrite: true });
  } catch (error) {
    try {
      if (temp.exists) temp.delete();
    } catch {
      // 忽略临时文件清理失败
    }
    throw error;
  }
}

export const files = {
  directory(): Directory {
    return backups();
  },

  write(name: string, bytes: Uint8Array): StoredFile {
    const dir = backups();
    const temp = new File(dir, `.tmp-${uniqueTag()}-${name}`);
    const target = new File(dir, name);
    try {
      temp.create({ intermediates: true, overwrite: true });
      temp.writeSync(bytes);
      temp.moveSync(target, { overwrite: true });
      const written = new File(dir, name);
      return { name, uri: written.uri, size: written.info().size ?? bytes.length };
    } catch (error) {
      try {
        if (temp.exists) temp.delete();
      } catch {
        // 忽略临时文件清理失败
      }
      throw error;
    }
  },

  writeCache(name: string, bytes: Uint8Array): StoredFile {
    const file = new File(Paths.cache, name);
    file.create({ intermediates: true, overwrite: true });
    file.writeSync(bytes);
    return { name, uri: file.uri, size: file.info().size ?? bytes.length };
  },

  read(uri: string): Uint8Array {
    return new File(uri).bytesSync();
  },

  list(): StoredFile[] {
    return backups()
      .list()
      .filter((entry): entry is File => entry instanceof File && !entry.name.startsWith('.tmp-'))
      .map((file) => ({
        name: file.name || (file.uri.split('/').pop() ?? 'backup.bloom'),
        uri: file.uri,
        size: file.info().size ?? 0,
      }))
      .sort((a, b) => b.name.localeCompare(a.name));
  },

  remove(uri: string): void {
    const file = new File(uri);
    if (file.exists) file.delete();
  },

  async pick(): Promise<string | null> {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    if (result.canceled || result.assets.length === 0) return null;
    return result.assets[0].uri;
  },

  async share(uri: string, mimeType: string, dialogTitle: string): Promise<void> {
    await Sharing.shareAsync(uri, { mimeType, dialogTitle, UTI: 'com.bloom.habit.backup' });
  },

  /** 读取 media/mood 中的单张照片；文件名由备份模块预先校验 */
  readMoodPhoto(fileName: string): Uint8Array | null {
    const file = new File(Paths.document, 'next-media', 'mood', fileName);
    return file.exists ? file.bytesSync() : null;
  },

  hasMoodPhotoDir(): boolean {
    return moodDir().exists;
  },

  listMoodPhotos(): DirectoryEntries {
    return listDirEntries(moodDir());
  },

  /** 显式准备空暂存目录，保证零媒体恢复与普通恢复走同一套切换流程 */
  prepareMoodPhotoStaging(restoreId: string): void {
    mediaRoot();
    const staged = stagingDir(restoreId);
    if (staged.exists) staged.delete();
    staged.create({ intermediates: true, idempotent: true });
  },

  /** 恢复前把照片写进同文件系统的新目录，调用方成功后再整体替换 */
  writeMoodPhotoStaging(restoreId: string, fileName: string, bytes: Uint8Array): void {
    const staged = stagingDir(restoreId);
    if (!staged.exists) staged.create({ intermediates: true, idempotent: true });
    const file = new File(staged, fileName);
    file.create({ intermediates: true, overwrite: true });
    file.writeSync(bytes);
  },

  hasMoodPhotoStaging(restoreId: string): boolean {
    return stagingDir(restoreId).exists;
  },

  listMoodPhotoStaging(restoreId: string): DirectoryEntries {
    return listDirEntries(stagingDir(restoreId));
  },

  readMoodPhotoStaging(restoreId: string, fileName: string): Uint8Array | null {
    const file = new File(Paths.document, 'next-media', `.restore-${restoreId}`, fileName);
    return file.exists ? file.bytesSync() : null;
  },

  hasMoodPhotoPrevious(restoreId: string): boolean {
    return previousDir(restoreId).exists;
  },

  /**
   * 幂等切换媒体目录：旧目录先移至 .previous-{id}，再把暂存目录移到 mood。
   * 不在这里删除 .previous-{id}，由上层完成一致性校验与提交后再清理。
   */
  swapMoodPhotoStaging(restoreId: string): void {
    mediaRoot();
    if (!stagingDir(restoreId).exists) {
      throw new Error(`恢复暂存目录缺失：.restore-${restoreId}`);
    }
    if (moodDir().exists) {
      if (previousDir(restoreId).exists) {
        throw new Error(`旧媒体备份目录冲突：.previous-${restoreId}`);
      }
      moodDir().moveSync(previousDir(restoreId));
    }
    try {
      stagingDir(restoreId).moveSync(moodDir());
    } catch (error) {
      if (!moodDir().exists && previousDir(restoreId).exists) {
        try {
          previousDir(restoreId).moveSync(moodDir());
        } catch {
          // 保留 .previous-{restoreId} 供后续恢复/诊断
        }
      }
      throw error;
    }
  },

  /** 回滚媒体目录到恢复前状态；绝不先删 .previous 再移回 */
  restoreMoodPhotoPrevious(restoreId: string, hadOldMoodDir: boolean): void {
    mediaRoot();
    if (previousDir(restoreId).exists) {
      const discard = discardDir(restoreId);
      if (discard.exists) discard.delete();
      let movedToDiscard = false;
      if (moodDir().exists) {
        moodDir().moveSync(discardDir(restoreId));
        movedToDiscard = true;
      }
      try {
        previousDir(restoreId).moveSync(moodDir());
      } catch (error) {
        if (movedToDiscard && !moodDir().exists && discardDir(restoreId).exists) {
          try {
            discardDir(restoreId).moveSync(moodDir());
          } catch {
            // 保留现场供排查
          }
        }
        throw error;
      }
      if (discardDir(restoreId).exists) discardDir(restoreId).delete();
      return;
    }
    if (!hadOldMoodDir && moodDir().exists) {
      moodDir().delete();
    }
  },

  removeMoodPhotoPrevious(restoreId: string): void {
    const prev = previousDir(restoreId);
    if (prev.exists) prev.delete();
  },

  removeMoodPhotoDiscard(restoreId: string): void {
    const discard = discardDir(restoreId);
    if (discard.exists) discard.delete();
  },

  /** 导入失败时只清掉临时目录，不碰现有照片 */
  removeMoodPhotoStaging(restoreId: string): void {
    const staged = stagingDir(restoreId);
    if (staged.exists) staged.delete();
  },

  listOrphanRestoreArtifacts(): { stagingIds: string[]; previousIds: string[]; discardIds: string[] } {
    const root = new Directory(Paths.document, 'next-media');
    const stagingIds: string[] = [];
    const previousIds: string[] = [];
    const discardIds: string[] = [];
    if (!root.exists) return { stagingIds, previousIds, discardIds };
    for (const entry of root.list()) {
      if (!(entry instanceof Directory)) continue;
      if (entry.name.startsWith('.restore-')) stagingIds.push(entry.name.slice('.restore-'.length));
      else if (entry.name.startsWith('.previous-')) previousIds.push(entry.name.slice('.previous-'.length));
      else if (entry.name.startsWith('.discard-')) discardIds.push(entry.name.slice('.discard-'.length));
    }
    return { stagingIds, previousIds, discardIds };
  },

  readRestoreJournal(): string | null {
    const file = journalFile();
    return file.exists ? file.textSync() : null;
  },

  /** 不可变初始日志：只在不存在时写入，避免 iOS moveSync(overwrite) 先删后移的强杀丢失窗口 */
  writeRestoreJournal(json: string): void {
    const dir = restoreRoot();
    const target = journalFile();
    if (target.exists) {
      throw new Error('恢复日志已存在，拒绝覆盖');
    }
    const temp = new File(dir, `.tmp-journal-${uniqueTag()}.json`);
    try {
      temp.create({ intermediates: true, overwrite: true });
      temp.writeSync(json);
      temp.moveSync(target);
    } catch (error) {
      try {
        if (temp.exists) temp.delete();
      } catch {
        // 忽略临时文件清理失败
      }
      throw error;
    }
  },

  removeRestoreJournal(): void {
    const file = journalFile();
    if (file.exists) file.delete();
  },

  /** 阶段旁文件：每次推进写入独立标记文件，不修改或删除已有初始日志 */
  writeRestorePhaseMarker(restoreId: string, phase: string): void {
    const dir = restoreRoot();
    const target = phaseMarkerFile(restoreId, phase);
    if (target.exists) return;
    const temp = new File(dir, `.tmp-phase-${uniqueTag()}.flag`);
    try {
      temp.create({ intermediates: true, overwrite: true });
      temp.writeSync(phase);
      temp.moveSync(target);
    } catch (error) {
      try {
        if (temp.exists) temp.delete();
      } catch {
        // 忽略临时文件清理失败
      }
      if (!target.exists) throw error;
    }
  },

  readRestorePhaseMarkers(restoreId: string): string[] {
    const dir = new Directory(Paths.document, 'next-restore');
    if (!dir.exists) return [];
    const prefix = `phase-${restoreId}-`;
    const suffix = '.flag';
    const phases: string[] = [];
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.startsWith(prefix) && entry.name.endsWith(suffix)) {
        phases.push(entry.name.slice(prefix.length, -suffix.length));
      }
    }
    return phases;
  },

  removeRestorePhaseMarkers(restoreId: string): void {
    const dir = new Directory(Paths.document, 'next-restore');
    if (!dir.exists) return;
    const prefix = `phase-${restoreId}-`;
    const suffix = '.flag';
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.startsWith(prefix) && entry.name.endsWith(suffix)) {
        entry.delete();
      }
    }
  },

  listRestorePhaseFlagIds(): string[] {
    const dir = new Directory(Paths.document, 'next-restore');
    if (!dir.exists) return [];
    const ids: string[] = [];
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.startsWith('phase-') && entry.name.endsWith('.flag')) {
        ids.push(entry.name);
      }
    }
    return ids;
  },

  readRestoreRollback(restoreId: string): string | null {
    const file = rollbackFile(restoreId);
    return file.exists ? file.textSync() : null;
  },

  writeRestoreRollback(restoreId: string, json: string): void {
    const dir = restoreRoot();
    writeAtomicText(dir, rollbackFile(restoreId), json, 'rollback');
  },

  removeRestoreRollback(restoreId: string): void {
    const file = rollbackFile(restoreId);
    if (file.exists) file.delete();
  },

  listRestoreRollbackIds(): string[] {
    const dir = new Directory(Paths.document, 'next-restore');
    if (!dir.exists) return [];
    const ids: string[] = [];
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.startsWith('rollback-') && entry.name.endsWith('.json')) {
        ids.push(entry.name.slice('rollback-'.length, -'.json'.length));
      }
    }
    return ids;
  },

  /** 从微信或文件 App 丢进来的地址，复制进缓存后再读 */
  adopt(uri: string): string {
    const name = `incoming-${clock.systemNow()}.bloom`;
    const dest = new File(Paths.cache, name);
    if (dest.exists) dest.delete();
    new File(uri).copySync(dest);
    return dest.uri;
  },
};
