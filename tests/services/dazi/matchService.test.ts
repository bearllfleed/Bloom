import { createHmac, createHash } from 'node:crypto';
import { matchProjects, matchTag, shapeOf } from '@/services/dazi/matchService';
import type { NestChoice } from '@/domain/dazi/nest';
import type { RecoveryGrantSummary } from '@/domain/dazi/recoveryContract';

const id = '019483fa-30b3-7000-8133-abcdefffffff';
const p = {
  id,
  name: '喝水',
  kind: 'amount',
  progress: { date: '2026-12-15', percent: 25, detail: { value: 500, target: 2000, unit: '毫升' } },
} as NestChoice;
const key = Buffer.alloc(32, 255);
const mac = (s: string) => createHmac('sha256', key).update(s).digest('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const tag = mac('bloom:nest:match:v1/' + id);
const entry = {
  grantId: 'g',
  version: 1,
  lookup: hash(tag),
  shapeHash: hash(mac('bloom:nest:shape:v1/' + id + '/' + shapeOf(p))),
};
const account = { keys: [{ version: 1, key: key.toString('base64url') }], entries: [entry] };
const grants = [{ grantId: 'g', projectKey: 'k' }] as RecoveryGrantSummary[];
test('与独立 HMAC 实现一致，限定 UUID 和密钥长度', () => {
  expect(matchTag(key, id.toUpperCase())).toBe(tag);
  expect(matchTag(Buffer.alloc(32), id)).not.toBe(tag);
  expect(() => matchTag(key, 'legacy')).toThrow();
  expect(() => matchTag(key.subarray(1), id)).toThrow();
});
test('改名保留候选，重复标识、周期变化及跨组冲突均不推荐', () => {
  const find = (...rows: NestChoice[]) => matchProjects(account, grants, rows).hints.g?.local;
  expect(find({ ...p, name: '水' })).toBe(id);
  expect(find(p, { ...p, id: id.toUpperCase() })).toBeUndefined();
  expect(find({ ...p, periodType: 'week' })).toBeUndefined();
  const conflict = matchProjects(
    { ...account, entries: [entry, { ...entry, grantId: 'b' }] },
    [...grants, { grantId: 'b', projectKey: 'x' } as RecoveryGrantSummary],
    [p],
  );
  expect(conflict.proofs.size).toBe(0);
  expect(conflict.hints.g?.local).toBeUndefined();
});
