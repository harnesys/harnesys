import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const orgSettingsTable = sqliteTable('org_settings', {
  orgId: text('org_id').primaryKey(),
  general: text('general').notNull().default('{}'),
  browser: text('browser').notNull().default('{}'),
  webSearch: text('web_search').notNull().default('{}'),
  toolchain: text('toolchain').notNull().default('{}'),
  delivery: text('delivery').notNull().default('{}'),
  vcs: text('vcs').notNull().default('{}'),
  promptEnhancer: text('prompt_enhancer').notNull().default('{}'),
  onboarding: text('onboarding').notNull().default('{}'),
  autoMode: text('auto_mode').notNull().default('{}'),
  contentGuard: text('content_guard').notNull().default('{}'),
  updatedAt: text('updated_at').notNull(),
});
export type OrgSettingsRow = typeof orgSettingsTable.$inferSelect;
export type OrgSettingsInsert = typeof orgSettingsTable.$inferInsert;
