import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  MatchCatalogData,
  MatchEvidence,
  MatchProof,
  RecoveryGrantSummary,
} from '../../src/domain/dazi/recoveryContract';
import { hashDigest } from './db';

const grace = 30 * 86400000;
export const matchingEnabled = () =>
  process.env.BLOOM_DISABLE_MATCHING !== '1' && process.env.BLOOM_DISABLE_TAKEOVER !== '1';
type Row = { version: number; sealed: string };
function aad(account: string, version: number) {
  return Buffer.from(JSON.stringify(['bloom:match-key:v1', account, version]));
}
function seal(root: Buffer, account: string, version: number) {
  const iv = randomBytes(12),
    key = randomBytes(32);
  try {
    const cipher = createCipheriv('aes-256-gcm', root, iv);
    cipher.setAAD(aad(account, version));
    return Buffer.concat([iv, cipher.update(key), cipher.final(), cipher.getAuthTag()]).toString('base64url');
  } finally {
    key.fill(0);
  }
}
function open(root: Buffer, account: string, { version, sealed }: Row) {
  const data = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', root, data.subarray(0, 12));
  decipher.setAAD(aad(account, version));
  decipher.setAuthTag(data.subarray(-16));
  const key = Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
  try {
    return { version, key: key.toString('base64url') };
  } finally {
    key.fill(0);
  }
}
// Invoked only under the authenticated recovery transaction. Never persist the catalog in receipts.
export function matchCatalog(
  db: DatabaseSync,
  id: string,
  grants: RecoveryGrantSummary[],
  now: number,
  secret: string,
): MatchCatalogData {
  if (!matchingEnabled() || !grants.length) return { keys: [], entries: [] };
  const target = Number(process.env.BLOOM_MATCH_KEY_VERSION ?? 1);
  if (!Number.isSafeInteger(target) || target < 1) throw Error('Invalid match key version');
  const root = createHmac('sha256', secret).update('bloom:match:wrapping:v1').digest();
  try {
    db.prepare('DELETE FROM match_keys WHERE expires<=?').run(now);
    const current = db.prepare('SELECT version FROM match_keys WHERE account_id=? AND expires IS NULL').get(id);
    if (!current || Number(current.version) < target) {
      db.prepare('UPDATE match_keys SET expires=? WHERE account_id=? AND expires IS NULL').run(now + grace, id);
      db.prepare('INSERT INTO match_keys VALUES(?,?,?,NULL)').run(id, target, seal(root, id, target));
    }
    const keys = (
      db.prepare('SELECT version,sealed FROM match_keys WHERE account_id=? ORDER BY version DESC').all(id) as Row[]
    ).map((r) => open(root, id, r));
    const allowed = new Set(grants.map((g) => g.grantId));
    const entries = (
      db
        .prepare(
          `SELECT mg.grant_id AS grantId,m.version,m.lookup,m.shape_hash AS shapeHash
 FROM matched_grants mg JOIN project_matches m USING(account_id,project_key) WHERE mg.account_id=?`,
        )
        .all(id) as MatchCatalogData['entries']
    ).filter((e) => allowed.has(e.grantId));
    return { keys, entries };
  } finally {
    root.fill(0);
  }
}

type Mapping = { version: number; lookup: string; shape_hash: string };
function equal(row: Mapping | undefined, proof?: MatchProof) {
  return (
    !!row &&
    !!proof &&
    proof.version === row.version &&
    hashDigest(proof.tag) === row.lookup &&
    hashDigest(proof.shape) === row.shape_hash
  );
}
// All checks and changes roll back with resumeShares when any row fails.
export function bindMatches(
  db: DatabaseSync,
  id: string,
  key: string,
  grantIds: string[],
  evidence: MatchEvidence | undefined,
  mode: 'manual' | 'exact' | 'register',
  now: number,
): boolean {
  const clear = () => db.prepare('DELETE FROM project_matches WHERE account_id=? AND project_key=?').run(id, key);
  if (!evidence) {
    if (mode !== 'manual') return false;
    // A legacy client may have replaced the personal project. Never keep a stale mapping.
    clear();
    return true;
  }
  if (!matchingEnabled()) return false;
  const current = evidence.current;
  const version = db.prepare('SELECT version FROM match_keys WHERE account_id=? AND expires IS NULL').get(id);
  if (version?.version !== current.version || current.version < Number(process.env.BLOOM_MATCH_KEY_VERSION ?? 1))
    return false;
  const old = db
    .prepare(
      `SELECT version,lookup,shape_hash FROM project_matches JOIN match_keys USING(account_id,version)
 WHERE account_id=? AND project_key=? AND (expires IS NULL OR expires>?)`,
    )
    .get(id, key, now) as Mapping | undefined;
  const same = equal(old, current) || equal(old, evidence.previous);
  const mapped = db.prepare('SELECT grant_id FROM matched_grants WHERE account_id=? AND project_key=?').all(id, key);
  if (mode === 'exact' && (!same || !grantIds.every((g) => mapped.some((m) => m.grant_id === g)))) return false;
  if (mode === 'register' && old && !same) return false;
  const lookup = hashDigest(current.tag);
  for (const proof of [current, evidence.previous]) {
    if (
      proof &&
      db
        .prepare('SELECT 1 FROM project_matches WHERE account_id=? AND version=? AND lookup=? AND project_key<>?')
        .get(id, proof.version, hashDigest(proof.tag), key)
    )
      return false;
  }
  if (!same) {
    if (
      old &&
      db
        .prepare("SELECT grant_id FROM nest_participants WHERE account_id=? AND project_key=? AND sync_state='active'")
        .all(id, key)
        .some((r) => !grantIds.includes(String(r.grant_id)))
    )
      return false;
    clear();
  }
  db.prepare(
    `INSERT INTO project_matches(account_id,project_key,version,lookup,shape_hash) VALUES(?,?,?,?,?)
 ON CONFLICT(account_id,project_key) DO UPDATE SET version=excluded.version,lookup=excluded.lookup,shape_hash=excluded.shape_hash`,
  ).run(id, key, current.version, lookup, hashDigest(current.shape));
  for (const grant of grantIds)
    db.prepare('INSERT OR IGNORE INTO matched_grants(grant_id,account_id,project_key) VALUES(?,?,?)').run(
      grant,
      id,
      key,
    );
  return true;
}
