import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import type { NestChoice } from '@/domain/dazi/nest';
import type { MatchCatalogData, MatchProof, MatchEvidence, RecoveryGrantSummary } from '@/domain/dazi/recoveryContract';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encode = (value: Uint8Array) => fromByteArray(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const digest = (value: string) => bytesToHex(sha256(utf8ToBytes(value)));
export function matchTag(key: Uint8Array, id: string) {
  if (!uuid.test(id) || key.length !== 32) throw Error('不支持的项目标识');
  return encode(hmac(sha256, key, utf8ToBytes('bloom:nest:match:v1/' + id.toLowerCase())));
}
export function shapeOf(p: NestChoice) {
  return JSON.stringify([
    p.kind,
    p.periodType ?? 'day',
    p.weekStart ?? null,
    p.precision ?? 0,
    p.progress?.detail?.unit.trim().normalize('NFC') ?? '',
  ]);
}
export type MatchHint = { local?: string; reason?: string; rotate?: boolean; registered: boolean };
export type MatchIndex = { enabled: boolean; hints: Record<string, MatchHint>; proofs: Map<string, MatchEvidence> };
export function emptyMatches(): MatchIndex {
  return { enabled: false, hints: {}, proofs: new Map() };
}
export function matchProjects(
  catalog: MatchCatalogData,
  grants: RecoveryGrantSummary[],
  projects: NestChoice[],
): MatchIndex {
  const result = emptyMatches();
  const { keys, entries } = catalog;
  if (!keys.length) return result;
  result.enabled = true;
  const byTag = new Map<string, { p: NestChoice; proof: MatchProof }>();
  const counts = new Map<string, number>();
  for (const p of projects) counts.set(p.id.toLowerCase(), (counts.get(p.id.toLowerCase()) ?? 0) + 1);
  for (const { key, version } of keys) {
    const bytes = toByteArray(key + '=');
    try {
      for (const p of projects) {
        if (!uuid.test(p.id) || p.unavailable || !p.progress || counts.get(p.id.toLowerCase()) !== 1) continue;
        const tag = matchTag(bytes, p.id);
        const shape = encode(
          hmac(sha256, bytes, utf8ToBytes('bloom:nest:shape:v1/' + p.id.toLowerCase() + '/' + shapeOf(p))),
        );
        const proof = { version, tag, shape };
        byTag.set(version + ':' + digest(tag), { p, proof });
        if (version === keys[0]!.version) result.proofs.set(p.id, { current: proof });
      }
    } finally {
      bytes.fill(0);
    }
  }
  const linked = new Map<string, Set<string>>();
  for (const entry of entries) {
    const g = grants.find((x) => x.grantId === entry.grantId);
    if (!g) continue;
    const hit = byTag.get(entry.version + ':' + entry.lookup);
    if (!hit) {
      result.hints[g.grantId] = { registered: true, reason: '本机没有可用的原项目，可导入备份或手动选择。' };
      continue;
    }
    const { p, proof } = hit;
    const group = linked.get(p.id) ?? new Set<string>();
    group.add(g.projectKey);
    linked.set(p.id, group);
    if (digest(proof.shape) !== entry.shapeHash) {
      result.hints[g.grantId] = { registered: true, reason: '原项目的周期、单位或计量方式有变化，请手动核对。' };
      continue;
    }
    const evidence = result.proofs.get(p.id)!;
    const rotate = evidence.current.version !== entry.version;
    if (rotate) evidence.previous = proof;
    result.hints[g.grantId] = { registered: true, local: p.id, rotate };
  }
  for (const [local, group] of linked) {
    if (group.size <= 1) continue;
    result.proofs.delete(local);
    for (const g of grants)
      if (group.has(g.projectKey))
        result.hints[g.grantId] = { registered: true, reason: '发现多组关联，请先核对原来的分享。' };
  }
  return result;
}
