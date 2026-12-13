import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const modelConcurrencyLeasesTable = sqliteTable('model_concurrency_leases', {
  orgId: text('org_id').notNull().default(''),
  ownerId: text('owner_id').notNull().default(''),
  leaseId: text('lease_id').primaryKey(),
  providerKey: text('provider_key').notNull(),
  modelKey: text('model_key').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export type ModelConcurrencyLeaseRow = typeof modelConcurrencyLeasesTable.$inferSelect;
export type ModelConcurrencyLeaseInsert = typeof modelConcurrencyLeasesTable.$inferInsert;
