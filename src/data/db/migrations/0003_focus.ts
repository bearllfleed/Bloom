import type { Migration } from '../migrator';
export const migration0003: Migration = {
  version: 3,
  name: '专注计时区间和入账关联',
  sql: `CREATE TABLE focus_sessions (id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, active INTEGER NOT NULL CHECK(active IN (0,1)), state_json TEXT NOT NULL);
 CREATE UNIQUE INDEX idx_focus_active ON focus_sessions(active) WHERE active=1;
 ALTER TABLE checkins ADD COLUMN session_id TEXT REFERENCES focus_sessions(id) ON DELETE CASCADE;
 CREATE UNIQUE INDEX idx_checkins_session_date ON checkins(session_id,date) WHERE session_id IS NOT NULL;`,
};
