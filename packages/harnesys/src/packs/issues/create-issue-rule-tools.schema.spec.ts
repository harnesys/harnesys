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

describe('board_rule_save schema shapes for script steps', () => {
  const ruleTools = () => createIssueRuleTools({ issues: {} as never, resolveScope: () => scope });

  test('trigger schema exposes script_settled step, outcomes, statusKey and verdict filters', () => {
    const trigger = (
      toolOf(ruleTools(), 'board_rule_save').input as {
        properties: {
          trigger: {
            properties: {
              type: { enum: string[] };
              step: { type: string; pattern: string; description: string };
              outcomes: {
                minItems: number;
                items: { enum: string[] };
                description: string;
              };
              statusKey: { description: string };
              verdicts: { description: string };
              noVerdict: { description: string };
            };
          };
        };
      }
    ).properties.trigger.properties;

    expect(trigger.type.enum).toContain('script_settled');
    expect(trigger.step).toMatchObject({
      type: 'string',
      pattern: '^[a-z0-9][a-z0-9_-]{0,48}$',
    });
    expect(trigger.step.description).toContain('script_settled');
    expect(trigger.outcomes.minItems).toBe(1);
    expect(trigger.outcomes.items.enum).toEqual([
      'completed',
      'failed',
      'budget-exhausted',
      'cancelled',
      'timeout',
    ]);
    expect(trigger.outcomes.description).toContain('script_settled');
    expect(trigger.outcomes.description).toContain('timeout');
    expect(trigger.statusKey.description).toContain('script_settled');
    expect(trigger.verdicts.description).toContain('script_settled');
    expect(trigger.verdicts.description).toContain('script verdict');
    expect(trigger.noVerdict.description).toContain('script_settled');
    expect(trigger.noVerdict.description).toContain('script recorded no verdict');
  });

  test('action schema exposes run_script step, script contract, verdicts, phase and comment', () => {
    const action = (
      toolOf(ruleTools(), 'board_rule_save').input as {
        properties: {
          actions: {
            items: {
              properties: {
                type: { enum: string[] };
                step: { type: string; pattern: string; description: string };
                script: {
                  type: string;
                  description: string;
                  required: string[];
                  properties: {
                    command: { type: string; minLength: number; maxLength: number };
                    args: {
                      type: string;
                      maxItems: number;
                      items: { type: string; maxLength: number };
                    };
                    shell: { type: string; enum: string[]; description: string };
                    timeoutS: { type: string; minimum: number; maximum: number };
                    env: {
                      type: string;
                      additionalProperties: { type: string; maxLength: number };
                    };
                  };
                };
                verdicts: {
                  type: string;
                  minItems: number;
                  maxItems: number;
                  uniqueItems: boolean;
                  items: { type: string; pattern: string };
                  description: string;
                };
                phase: { type: string; enum: string[]; description: string };
                comment: { type: string; enum: string[]; description: string };
              };
            };
          };
        };
      }
    ).properties.actions.items.properties;

    expect(action.type.enum).toContain('run_script');
    expect(action.step).toMatchObject({
      type: 'string',
      pattern: '^[a-z0-9][a-z0-9_-]{0,48}$',
    });
    expect(action.script.type).toBe('object');
    expect(action.script.required).toEqual(['command']);
    expect(action.script.properties.command).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 8000,
    });
    expect(action.script.properties.args).toMatchObject({
      type: 'array',
      maxItems: 64,
      items: { type: 'string', maxLength: 4000 },
    });
    expect(action.script.properties.shell).toMatchObject({
      type: 'string',
      enum: ['bash', 'zsh', 'sh', 'powershell'],
    });
    expect(action.script.properties.timeoutS).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 3600,
    });
    expect(action.script.properties.env).toMatchObject({
      type: 'object',
      additionalProperties: { type: 'string', maxLength: 4000 },
    });
    expect(action.verdicts).toMatchObject({
      type: 'array',
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
      items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,38}$' },
    });
    expect(action.phase.enum).toEqual(['gate', 'effect']);
    expect(action.phase.description).toContain('gate');
    expect(action.phase.description).toContain('effect');
    expect(action.comment.enum).toEqual(['always', 'on_failure', 'never']);
  });

  test('description and schema fields document workspace, stdin/stdout, phases, branching and warnings', () => {
    const tool = toolOf(ruleTools(), 'board_rule_save');
    const description = tool.description;
    expect(description).toContain('run_script');
    expect(description).toContain('script_settled');
    expect(description).toContain('script-dead-ref');
    expect(description).toContain('script-duplicate-step');
    const input = tool.input as {
      properties: {
        trigger: {
          properties: {
            step: { description: string };
            statusKey: { description: string };
            outcomes: { description: string };
          };
        };
        conditions: { description: string };
        actions: {
          items: {
            properties: {
              script: { description: string };
              phase: { description: string };
              comment: { description: string };
            };
          };
        };
      };
    };
    const action = input.properties.actions.items.properties;
    expect(action.script.description).toContain('card workspace');
    expect(action.script.description).toContain('board-script JSON document');
    expect(action.script.description).toContain('single JSON object');
    expect(action.script.description).toContain('verdict matches one of them');
    expect(action.script.description).toContain('invalid or missing output settles failed');
    expect(action.script.description).toContain('Exit 0 settles completed');
    expect(action.script.description).toContain('timeout settles timeout');
    expect(action.script.description).toContain('stopped script settles cancelled');
    expect(action.comment.description).toContain(
      'on_failure posts unless the outcome is completed',
    );
    expect(action.phase.description).toContain('phase=gate (default)');
    expect(action.phase.description).toContain('phase=effect runs detached');
    expect(input.properties.trigger.properties.step.description).toContain('script_settled');
    expect(input.properties.trigger.properties.step.description).toContain('workflow_settled');
    expect(input.properties.trigger.properties.statusKey.description).toContain(
      'column where the card waits',
    );
    expect(input.properties.trigger.properties.outcomes.description).toContain('workflow_settled');
    expect(input.properties.conditions.description).toContain('attempts conditions');
  });
});
