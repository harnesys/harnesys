import { BoardRuleInputSchema } from '@harnesys/contracts';
import type { BoardRuleInput, IssueBoardRecord } from '../../ports/issue-tracker.ts';

export interface BoardRuleSaveInput extends Partial<BoardRuleInput> {
  boardId: string;
  ruleId?: string;
  preview?: boolean;
  issueId?: string;
}

const LABEL_ID_HINT =
  '; labelId must be a label id from label action "list" (or created with label action "create"), exact label titles work in issue_update but rules take ids';

function ruleInputHint(path: string): string {
  if (path.endsWith('labelId')) {
    return LABEL_ID_HINT;
  }
  if (path === 'actions') {
    return '; pass at least one action object (type + its required fields)';
  }
  if (/(^|\.)type$/.test(path)) {
    return '; use a type listed in the schema enum; details: issue-ops references/board-rule-save.md';
  }
  if (path === 'trigger.statusKey') {
    return '; pass the column key from issue_board_list (status_entered requires statusKey)';
  }
  if (path === 'trigger.step') {
    return '; pass the lowercase action step slug shared with its run_script/run_workflow action';
  }
  if (path === 'trigger.outcomes') {
    return '; list the settled outcomes the trigger reacts to (completed, failed, budget-exhausted or timeout, cancelled)';
  }
  if (/^actions\.\d+\.step$/.test(path)) {
    return '; pass a lowercase slug (a-z, 0-9, _ and -; 1-49 chars) shared with its *_settled trigger';
  }
  if (/^actions\.\d+\.statusKey$/.test(path)) {
    return '; pass the target column key from issue_board_list';
  }
  if (/^actions\.\d+\.script(\.|$)/.test(path)) {
    return '; pass script { command, args?, shell?, timeoutS?, env? }';
  }
  if (/^actions\.\d+\.target(\.|$)/.test(path)) {
    return '; assign needs target { kind: "actor", actorId } | { kind: "department-lead"|"assignee-department-lead", ... }; resolve ids with org_directory';
  }
  if (/^actions\.\d+\.(targets|text)$/.test(path)) {
    return '; notify needs targets[] and text';
  }
  if (/^actions\.\d+\.workflowId$/.test(path)) {
    return '; pass a published workflow id; publish the workflow first';
  }
  if (/^actions\.\d+\.agentId$/.test(path)) {
    return '; pass an agent id from org_directory';
  }
  if (path.startsWith('guards')) {
    return '; guard check needs type and onFail (block|needs_owner|skip); has_label/has_not_label need labelId';
  }
  if (path.startsWith('conditions')) {
    return '; fill the fields required by the condition type (labelId, priority 1..4, issueType, value, scope/op)';
  }
  return '';
}

function valueAtPath(root: unknown, path: readonly PropertyKey[]): unknown {
  let current: unknown = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return current;
}

function valueHint(value: unknown): string {
  if (typeof value === 'string') {
    return ` ("${value}")`;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return ` (${String(value)})`;
  }
  if (Array.isArray(value)) {
    const text = JSON.stringify(value);
    return text.length <= 80 ? ` (${text})` : '';
  }
  return '';
}

function parseRuleInput(raw: BoardRuleInput): BoardRuleInput {
  const parsed = BoardRuleInputSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const parts = parsed.error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'input';
    const value = valueAtPath(raw, issue.path);
    return `${path}${valueHint(value)}: ${issue.message}${ruleInputHint(path)}`;
  });
  throw new Error(`invalid rule input — ${parts.join('; ')}`);
}

export function mergeRuleInput(
  input: BoardRuleSaveInput,
  board: IssueBoardRecord | undefined,
): BoardRuleInput {
  const existing = input.ruleId ? board?.rules.find((rule) => rule.id === input.ruleId) : undefined;
  if (input.ruleId !== undefined && existing === undefined) {
    throw new Error(
      `unknown rule on this board: ${input.ruleId}; call issue_board_list to read the board's rule ids or omit ruleId to create a new rule`,
    );
  }
  const trigger = input.trigger ?? existing?.trigger;
  const actions = input.actions ?? existing?.actions;
  if (trigger === undefined || actions === undefined) {
    throw new Error(
      'board_rule_save requires trigger and actions when creating a rule; pass trigger (e.g. { type: "status_entered", statusKey }) and actions (e.g. [{ type: "assign", target }]) or pass ruleId to update an existing rule',
    );
  }
  if (trigger.type === 'status_entered' && !trigger.statusKey) {
    throw new Error(
      'trigger.statusKey is required when trigger.type is status_entered; pass the column key from issue_board_list',
    );
  }
  return parseRuleInput({
    trigger,
    name: input.name ?? existing?.name,
    conditions: input.conditions ?? existing?.conditions ?? [],
    guards: input.guards ?? existing?.guards ?? [],
    actions,
    position: input.position ?? existing?.position ?? board?.rules.length ?? 0,
    enabled: input.enabled ?? existing?.enabled ?? true,
  });
}
