import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { actorsTable } from './actors.ts';
import { departmentsTable } from './departments.ts';

export const escalationPoliciesTable = sqliteTable(
  'escalation_policies',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    departmentId: text('department_id').references(() => departmentsTable.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    event: text('event').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    effectiveFrom: text('effective_from').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    orgEventUnique: uniqueIndex('escalation_policies_org_event')
      .on(table.orgId, table.event)
      .where(sql`department_id IS NULL`),
    deptEventUnique: uniqueIndex('escalation_policies_dept_event')
      .on(table.orgId, table.departmentId, table.event)
      .where(sql`department_id IS NOT NULL`),
  }),
);

export const escalationStepsTable = sqliteTable(
  'escalation_steps',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    policyId: text('policy_id')
      .notNull()
      .references(() => escalationPoliciesTable.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    afterMinutes: integer('after_minutes').notNull(),
    targetKind: text('target_kind').notNull(),
    targetId: text('target_id'),
    actionKind: text('action_kind').notNull(),
    actionConfig: text('action_config').notNull().default('{}'),
  },
  (table) => ({
    orgPolicyPositionUnique: uniqueIndex('escalation_steps_org_policy_position_unique').on(
      table.orgId,
      table.policyId,
      table.position,
    ),
  }),
);

export const escalationEventsTable = sqliteTable(
  'escalation_events',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    policyId: text('policy_id').notNull(),
    policyName: text('policy_name').notNull(),
    stepId: text('step_id').notNull(),
    stepPosition: integer('step_position').notNull(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    anchorAt: text('anchor_at').notNull(),
    state: text('state').notNull().default('claimed'),
    attempts: integer('attempts').notNull().default(1),
    actionKind: text('action_kind').notNull(),
    targetActorId: text('target_actor_id').references(() => actorsTable.id, {
      onDelete: 'set null',
    }),
    detail: text('detail'),
    lastError: text('last_error'),
    claimedAt: text('claimed_at').notNull(),
    finishedAt: text('finished_at'),
  },
  (table) => ({
    stateCheck: check(
      'escalation_events_state_check',
      sql`${table.state} IN ('claimed','done','skipped','failed')`,
    ),
    claimUnique: uniqueIndex('escalation_events_claim').on(
      table.orgId,
      table.stepId,
      table.subjectKind,
      table.subjectId,
      table.anchorAt,
    ),
    subjectIdx: index('escalation_events_subject_idx').on(
      table.orgId,
      table.subjectKind,
      table.subjectId,
      table.claimedAt,
    ),
    staleIdx: index('escalation_events_stale_idx').on(table.state, table.claimedAt),
  }),
);

export const escalationSeedStateTable = sqliteTable('escalation_seed_state', {
  orgId: text('org_id').primaryKey(),
  seededAt: text('seeded_at').notNull(),
});

export type EscalationPolicyRow = typeof escalationPoliciesTable.$inferSelect;
export type EscalationPolicyInsert = typeof escalationPoliciesTable.$inferInsert;
export type EscalationStepRow = typeof escalationStepsTable.$inferSelect;
export type EscalationStepInsert = typeof escalationStepsTable.$inferInsert;
export type EscalationEventRow = typeof escalationEventsTable.$inferSelect;
export type EscalationEventInsert = typeof escalationEventsTable.$inferInsert;
export type EscalationSeedStateRow = typeof escalationSeedStateTable.$inferSelect;
export type EscalationSeedStateInsert = typeof escalationSeedStateTable.$inferInsert;
