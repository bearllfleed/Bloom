import assert from 'node:assert/strict';
import { openDaziDatabase } from '../server/dazi/db';
import { DaziService } from '../server/dazi/service';

// Measure the list command with unrelated teams and no overdue transfers.
const db = openDaziDatabase(':memory:');
const service = new DaziService(db, () => 1704067200000);
const identity = service.issueIdentity('free');
const account = service.authenticate('Bearer ' + identity.token)!;
db.exec(`WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<100000)
  INSERT INTO teams(id,mode,pet,capacity,phase,created_at,updated_at)
  SELECT 'team-'||n,'private','cat',4,'forming',1,1 FROM ids`);
function list() {
  return service.execute(account, { requestId: 'poll', command: { type: 'list' } });
}
function measure(label: string, count: number) {
  const baseline = list();
  assert.ok(baseline.ok && baseline.reply.teams.length === count);
  const times = Array.from({ length: 51 }, () => {
    const start = performance.now();
    const result = list();
    const elapsed = performance.now() - start;
    assert.deepEqual(result, baseline);
    return elapsed;
  }).sort((a, b) => a - b);
  console.log(label, { median: times[25], p95: times[48] });
}
measure('100k unrelated teams (ms)', 0);
db.prepare(
  "INSERT INTO teams(id,owner_account_id,mode,theme,target,pet,capacity,phase,start_date,created_at,updated_at) VALUES ('active',?,'common','阅读',5,'dog',8,'active','2019-01-01',1,1)",
).run(account.id);
for (let i = 0; i < 8; i++) {
  const id = i === 0 ? account.id : service.authenticate('Bearer ' + service.issueIdentity('free').token)!.id;
  db.prepare(
    "INSERT INTO team_members(id,team_id,account_id,alias,owner,status,joined_at) VALUES (?,'active',?,?,?,'confirmed',1)",
  ).run('m' + i, id, 'Reader ' + i, Number(i === 0));
}
db.exec(`WITH RECURSIVE days(d) AS (VALUES('2019-01-01') UNION ALL SELECT date(d,'+1 day') FROM days WHERE d<'2024-01-01')
INSERT INTO daily_contributions SELECT 'active',id,d,1,1 FROM team_members CROSS JOIN days;`);
const active = list();
assert.ok(
  active.ok && active.reply.teams[0]?.todayCount === 8 && active.reply.teams[0].members.every((m) => m.value === 1),
);
measure('active team, 8 members, 5 years (ms)', 1);
db.close();
