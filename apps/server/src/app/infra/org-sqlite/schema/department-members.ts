import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { actorsTable } from './actors.ts';
import { departmentsTable } from './departments.ts';

export const departmentMembersTable = sqliteTable(
  'department_members',
  {
    orgId: text('org_id').notNull(),
    departmentId: text('department_id')
      .notNull()
      .references(() => departmentsTable.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => actorsTable.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
    joinedAt: text('joined_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.orgId, table.departmentId, table.actorId] }),
    roleCheck: check(
      'department_members_role_check',
      sql`${table.role} IN ('lead', 'deputy', 'member')`,
    ),
    oneLead: uniqueIndex('department_members_one_lead')
      .on(table.orgId, table.departmentId)
      .where(sql`role = 'lead'`),
    onePrimary: uniqueIndex('department_members_one_primary')
      .on(table.orgId, table.actorId)
      .where(sql`is_primary = 1`),
    actorIdx: index('department_members_actor_idx').on(table.orgId, table.actorId),
  }),
);

export type DepartmentMemberRow = typeof departmentMembersTable.$inferSelect;
export type DepartmentMemberInsert = typeof departmentMembersTable.$inferInsert;
