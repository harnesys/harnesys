import type { BoardStatus, RuleTrigger } from '@harnesys/contracts';
import {
  RuleActionSchema,
  RuleConditionSchema,
  RuleGuardSchema,
  RuleTriggerSchema,
} from '@harnesys/contracts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type { BoardRuleRecord, BoardRuleWrite } from '../../domain/issue/board.ts';
import { unknownRuleStatusRef } from '../../domain/issue/rule-status-refs.ts';
import type { BoardRulesTable } from '../persistence/schema/org-db.ts';

export function toRuleRecord(row: BoardRulesTable): BoardRuleRecord {
  const parsedTrigger = RuleTriggerSchema.safeParse({
    type: row.trigger_type,
    ...parseObject(row.trigger_payload, `broken rule trigger: ${row.id}`),
  });
  if (!parsedTrigger.success) {
    throw new RuleValidationException(`broken rule trigger: ${row.id}`);
  }
  const parsedConditions = RuleConditionSchema.array().safeParse(parseJson(row.conditions));
  if (!parsedConditions.success) {
    throw new RuleValidationException(`broken rule conditions: ${row.id}`);
  }
  const parsedGuards = RuleGuardSchema.array().safeParse(parseJson(row.guards || '[]'));
  if (!parsedGuards.success) {
    throw new RuleValidationException(`broken rule guards: ${row.id}`);
  }
  const parsedActions = RuleActionSchema.array().safeParse(parseJson(row.actions));
  if (!parsedActions.success || parsedActions.data.length === 0) {
    throw new RuleValidationException(`broken rule actions: ${row.id}`);
  }
  return {
    id: row.id,
    ...(row.name ? { name: row.name } : {}),
    trigger: parsedTrigger.data,
    conditions: parsedConditions.data,
    guards: parsedGuards.data,
    actions: parsedActions.data,
    position: row.position,
    enabled: row.enabled === 1,
    createdByUserId: row.created_by_user_id,
    createdByActorId: row.created_by_actor_id,
    createdAt: row.created_at,
  };
}

export function triggerPayload(trigger: RuleTrigger): Record<string, unknown> {
  if (trigger.type === 'status_entered') {
    return { statusKey: trigger.statusKey };
  }
  if (trigger.type === 'run_settled') {
    return {
      outcomes: trigger.outcomes,
      ...(trigger.statusKey === undefined ? {} : { statusKey: trigger.statusKey }),
      ...(trigger.verdicts === undefined ? {} : { verdicts: trigger.verdicts }),
      ...(trigger.noVerdict === undefined ? {} : { noVerdict: trigger.noVerdict }),
    };
  }
  if (trigger.type === 'script_settled' || trigger.type === 'workflow_settled') {
    return {
      step: trigger.step,
      outcomes: trigger.outcomes,
      ...(trigger.statusKey === undefined ? {} : { statusKey: trigger.statusKey }),
      ...(trigger.verdicts === undefined ? {} : { verdicts: trigger.verdicts }),
      ...(trigger.noVerdict === undefined ? {} : { noVerdict: trigger.noVerdict }),
    };
  }
  return {};
}

export function assertRuleStatusRefs(statuses: BoardStatus[], input: BoardRuleWrite): void {
  const unknown = unknownRuleStatusRef(new Set(statuses.map((status) => status.key)), input);
  if (unknown !== null) {
    throw new RuleValidationException(`unknown rule status: ${unknown.statusKey}`);
  }
}

function parseObject(raw: string, message: string): Record<string, unknown> {
  const parsed = parseJson(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RuleValidationException(message);
  }
  return parsed as Record<string, unknown>;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new RuleValidationException('broken rule json');
  }
}
