import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const threadMessageRatingsTable = sqliteTable(
  'thread_message_ratings',
  {
    orgId: text('org_id').notNull(),
    threadId: text('thread_id').notNull(),
    threadSeq: integer('thread_seq').notNull(),
    actorId: text('actor_id').notNull(),
    value: integer('value').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({
      columns: [table.orgId, table.threadId, table.threadSeq, table.actorId],
    }),
    threadIdx: index('thread_message_ratings_thread_idx').on(table.orgId, table.threadId),
  }),
);

export type ThreadMessageRatingRow = typeof threadMessageRatingsTable.$inferSelect;
export type ThreadMessageRatingInsert = typeof threadMessageRatingsTable.$inferInsert;
