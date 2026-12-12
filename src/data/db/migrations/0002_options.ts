import type { Migration } from '../migrator';
export const migration0002: Migration = {
  version: 2,
  name: '项目时段和提醒策略',
  sql: "ALTER TABLE projects ADD COLUMN options_json TEXT NOT NULL DEFAULT '{}';",
};
