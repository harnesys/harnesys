import type { Kysely, Transaction, UpdateObject } from 'kysely';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type { BoardRuleRecord, BoardRuleWrite, IssueBoardPatch } from '../../domain/issue/board.ts';
import type { BoardRulesTable, OrgDB } from '../persistence/schema/org-db.ts';
import { toRuleRecord, triggerPayload } from './board-rule-mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type RuleUpdate = UpdateObject<OrgDB, 'board_rules'>;
type BoardUpdate = UpdateObject<OrgDB, 'issue_boards'>;

export async function insertRule(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
  input: BoardRuleWrite,
): Promise<BoardRuleRecord> {
  const now = new Date().toISOString();
  const row: BoardRulesTable = {
    id: crypto.randomUUID(),
    org_id: orgId,
    board_id: boardId,
    name: input.name ?? null,
    trigger_type: input.trigger.type,
    trigger_payload: JSON.stringify(triggerPayload(input.trigger)),
    conditions: JSON.stringify(input.conditions),
    guards: JSON.stringify(input.guards),
    actions: JSON.stringify(input.actions),
    position: input.position,
    enabled: input.enabled ? 1 : 0,
    created_by_user_id: input.createdByUserId ?? null,
    created_by_actor_id: input.createdByActorId ?? null,
    created_at: now,
    updated_at: now,
  };
  const stored = await executor
    .insertInto('board_rules')
    .values(row)
    .returningAll()
    .executeTakeFirst();
  if (stored === undefined) {
    throw new RuleValidationException('rule was not stored');
  }
  return toRuleRecord(stored);
}

export async function updateRule(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
  input: BoardRuleWrite,
): Promise<BoardRuleRecord> {
  const ruleId = input.id;
  if (ruleId === undefined) {
    throw new RuleValidationException('unknown rule');
  }
  const existing = await executor
    .selectFrom('board_rules')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', ruleId)
    .executeTakeFirst();
  if (existing === undefined || existing.board_id !== boardId) {
    throw new RuleValidationException(`unknown rule: ${ruleId}`);
  }
  const updates: RuleUpdate = {
    name: input.name ?? null,
    trigger_type: input.trigger.type,
    trigger_payload: JSON.stringify(triggerPayload(input.trigger)),
    conditions: JSON.stringify(input.conditions),
    guards: JSON.stringify(input.guards),
    actions: JSON.stringify(input.actions),
    position: input.position,
    enabled: input.enabled ? 1 : 0,
    created_by_user_id: input.createdByUserId ?? existing.created_by_user_id,
    created_by_actor_id: existing.created_by_actor_id ?? input.createdByActorId ?? null,
    updated_at: new Date().toISOString(),
  };
  const row = await executor
    .updateTable('board_rules')
    .set(updates)
    .where('org_id', '=', orgId)
    .where('id', '=', ruleId)
    .returningAll()
    .executeTakeFirst();
  if (row === undefined) {
    throw new RuleValidationException(`unknown rule: ${ruleId}`);
  }
  return toRuleRecord(row);
}

export function boardPatchUpdates(patch: IssueBoardPatch): BoardUpdate {
  const updates: BoardUpdate = {};
  if (patch.name !== undefined) {
    updates.name = patch.name;
  }
  if (patch.description !== undefined) {
    updates.description = patch.description;
  }
  if (patch.color !== undefined) {
    updates.color = patch.color;
  }
  if (patch.icon !== undefined) {
    updates.icon = patch.icon;
  }
  if (patch.status !== undefined) {
    updates.status = patch.status;
  }
  if (patch.archivedAt !== undefined) {
    updates.archived_at = patch.archivedAt;
  }
  if (patch.departmentId !== undefined) {
    updates.department_id = patch.departmentId;
  }
  if (patch.maxRunsPerStatus !== undefined) {
    updates.max_runs_per_status = patch.maxRunsPerStatus ?? 10;
  }
  if (patch.maxConcurrentRuns !== undefined) {
    updates.max_concurrent_runs = patch.maxConcurrentRuns;
  }
  if (patch.updatedAt !== undefined) {
    updates.updated_at = patch.updatedAt;
  }
  return updates;
}
