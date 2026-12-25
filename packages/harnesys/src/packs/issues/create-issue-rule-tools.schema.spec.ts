import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

interface RuleSaveSchema {
  properties: {
    boardId: { type: string };
    ruleId: { type: string };
    name: { type: string };
    trigger: {
      required: string[];
      properties: {
        type: { enum: string[] };
        step: { type: string; description?: string };
        statusKey: { description: string };
        outcomes: {
          type: string;
          minItems: number;
          items: { enum: string[] };
          description: string;
        };
        verdicts: { type: string; minItems: number; items: { type: string }; description: string };
        noVerdict: { type: string };
      };
    };
    conditions: {
      description: string;
      items: {
        required: string[];
        properties: {
          type: { enum: string[] };
          labelId: { type: string };
          priority: { type: string };
          issueType: { enum: string[] };
          scope: { enum: string[] };
          op: { enum: string[] };
          value: Record<string, unknown>;
        };
      };
    };
    guards: {
      description: string;
      items: {
        required: string[];
        properties: {
          check: {
            required: string[];
            properties: {
              type: { enum: string[] };
              labelId: { type: string };
            };
          };
          onFail: { enum: string[] };
          reason: { type: string };
        };
      };
    };
    actions: {
      minItems: number;
      items: {
        required: string[];
        properties: {
          type: { enum: string[] };
          target: {
            required: string[];
            description: string;
            properties: {
              kind: { enum: string[] };
              actorId: { type: string };
              departmentId: { type: string };
            };
          };
          targets: {
            minItems: number;
            items: {
              required: string[];
              properties: {
                targetKind: { enum: string[] };
                actorId: { type: string };
                departmentId: { type: string };
                role: { enum: string[] };
              };
            };
          };
          agentId: { type: string; description: string };
          executionProfileId: { type: string };
          statusKey: { type: string };
          labelId: { type: string };
          text: { type: string };
          step: { type: string };
          script: {
            type: string;
            description: string;
            required: string[];
            properties: {
              command: { type: string };
              args: { type: string; items: { type: string } };
              shell: { enum: string[] };
              timeoutS: { type: string };
              env: { type: string; additionalProperties: { type: string } };
            };
          };
          verdicts: { type: string; minItems: number; items: { type: string } };
          phase: { enum: string[]; description: string };
          comment: { enum: string[]; description: string };
          workflowId: { type: string };
          workflowVersion: { type: string };
          args: { type: string };
        };
      };
    };
    position: { type: string };
    enabled: { type: string };
    preview: { type: string; description: string };
    issueId: { type: string };
  };
  required: string[];
}

function isRuleSaveSchema(schema: unknown): schema is RuleSaveSchema {
  return typeof schema === 'object' && schema !== null && 'properties' in schema;
}
function ruleSaveInput(tool: ToolDefinition): RuleSaveSchema {
  if (!isRuleSaveSchema(tool.input)) {
    throw new Error('board_rule_save input schema is missing properties');
  }
  return tool.input;
}

describe('board_rule_save compact schema', () => {
  const ruleTool = () =>
    toolOf(
      createIssueRuleTools({ issues: {} as never, resolveScope: () => scope }),
      'board_rule_save',
    );

  test('trigger schema retains every trigger type and conditional field', () => {
    const input = ruleSaveInput(ruleTool());
    const trigger = input.properties.trigger.properties;
    expect(input.required).toEqual(['boardId']);
    expect(trigger.type.enum).toEqual([
      'status_entered',
      'issue_created',
      'run_settled',
      'script_settled',
      'workflow_settled',
    ]);
    expect(trigger.step.type).toBe('string');
    expect(trigger.step.description).toContain('Action step slug');
    expect(trigger.statusKey.description).toContain('status_entered');
    expect(trigger.outcomes).toMatchObject({ type: 'array', minItems: 1 });
    expect(trigger.outcomes.items.enum).toEqual([
      'completed',
      'failed',
      'budget-exhausted',
      'cancelled',
      'timeout',
    ]);
    expect(trigger.outcomes.description).toContain('script/workflow');
    expect(trigger.outcomes.description).toContain('timeout');
    expect(trigger.outcomes.description).toContain('cancelled only when listed');
    expect(trigger.verdicts).toMatchObject({
      type: 'array',
      minItems: 1,
      items: { type: 'string' },
    });
    expect(trigger.verdicts.description).toContain('excludes noVerdict');
    expect(trigger.noVerdict).toEqual({ type: 'boolean' });
  });

  test('conditions, guards and actions retain fields, types, required and enums', () => {
    const input = ruleSaveInput(ruleTool());
    expect(input.properties.conditions.description).toContain('ANDed');
    expect(input.properties.conditions.description).toContain('attempts');
    const condition = input.properties.conditions.items;
    expect(condition.required).toEqual(['type']);
    expect(condition.properties.type.enum).toEqual([
      'has_label',
      'has_not_label',
      'has_priority',
      'has_type',
      'has_open_blockers',
      'assignee_kind',
      'attempts',
    ]);
    expect(condition.properties.labelId.type).toBe('string');
    expect(condition.properties.priority.type).toBe('integer');
    expect(condition.properties.issueType.enum).toContain('task');
    expect(condition.properties.scope.enum).toEqual(['status', 'assignee', 'rule']);
    expect(condition.properties.op.enum).toEqual(['gte', 'eq', 'lt']);

    const guards = input.properties.guards;
    expect(guards.description).toContain('blockedReason');
    expect(guards.description).toContain('skip');
    expect(guards.items.required).toEqual(['check', 'onFail']);
    expect(guards.items.properties.check.required).toEqual(['type']);
    expect(guards.items.properties.check.properties.type.enum).toEqual([
      'has_source',
      'has_branch',
      'has_label',
      'has_not_label',
      'no_open_blockers',
    ]);
    expect(guards.items.properties.check.properties.labelId.type).toBe('string');
    expect(guards.items.properties.onFail.enum).toEqual(['block', 'needs_owner', 'skip']);
    expect(guards.items.properties.reason.type).toBe('string');

    const action = input.properties.actions.items;
    expect(input.properties.actions.minItems).toBe(1);
    expect(action.required).toEqual(['type']);
    expect(action.properties.type.enum).toEqual([
      'assign',
      'set_status',
      'notify',
      'add_label',
      'remove_label',
      'unassign',
      'stop',
      'wake_agent',
      'redispatch',
      'run_script',
      'run_workflow',
    ]);
    expect(action.properties.target.required).toEqual(['kind']);
    expect(action.properties.target.description).toContain('org_directory');
    expect(action.properties.target.description).toContain('not agentId');
    expect(action.properties.target.properties.kind.enum).toEqual([
      'actor',
      'department-lead',
      'assignee-department-lead',
    ]);
    expect(action.properties.targets.minItems).toBe(1);
    expect(action.properties.targets.items.required).toEqual(['targetKind']);
    expect(action.properties.targets.items.properties.targetKind.enum).toEqual([
      'actor',
      'department-lead',
      'department-members',
      'org-role',
      'assignee',
      'assignee-department-lead',
      'author',
    ]);
    expect(action.properties.targets.items.properties.role.enum).toEqual(['owner', 'admin']);
    expect(action.properties.agentId.description).toContain('redispatch');
    for (const field of [
      'executionProfileId',
      'statusKey',
      'labelId',
      'text',
      'workflowId',
      'workflowVersion',
      'args',
    ] as const) {
      const schema = action.properties[field];
      expect(['string', 'integer', 'object']).toContain(schema.type);
    }
  });
  test('action schema retains script and workflow fields, defaults enums and constraints', () => {
    const input = ruleSaveInput(ruleTool());
    const action = input.properties.actions.items.properties;
    expect(action.step.type).toBe('string');
    expect(action.script.type).toBe('object');
    expect(action.script.required).toEqual(['command']);
    expect(action.script.description).toContain('card workspace');
    expect(action.script.description).toContain('board-script');
    expect(action.script.description).toContain('failed/timeout/cancelled');
    expect(action.script.properties.command.type).toBe('string');
    expect(action.script.properties.args).toMatchObject({
      type: 'array',
      items: { type: 'string' },
    });
    expect(action.script.properties.shell.enum).toEqual(['bash', 'zsh', 'sh', 'powershell']);
    expect(action.script.properties.timeoutS.type).toBe('integer');
    expect(action.script.properties.env).toMatchObject({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
    expect(action.verdicts).toMatchObject({
      type: 'array',
      minItems: 1,
      items: { type: 'string' },
    });
    expect(action.phase.enum).toEqual(['gate', 'effect']);
    expect(action.phase.description).toContain('gate');
    expect(action.phase.description).toContain('effect');
    expect(action.comment.enum).toEqual(['always', 'on_failure', 'never']);
  });
});
