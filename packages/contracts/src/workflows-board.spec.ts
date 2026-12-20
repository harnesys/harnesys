import { describe, expect, test } from 'bun:test';
import { BoardFlowSchema, BoardFlowWarningSchema } from './board-flow.ts';
import { RulePreviewWorkflowSchema, RunWorkflowActionSchema } from './board-scripts.ts';
import { WorkflowSettledTriggerSchema } from './board-triggers.ts';
import {
  BoardRulePreviewSchema,
  BoardRuleSchema,
  PreviewBoardRulesBodySchema,
  RuleActionSchema,
  RuleTriggerSchema,
} from './boards.ts';

const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const RULE_ID = '99999999-9999-4999-8999-999999999999';
const ISSUE_ID = '77777777-7777-4777-8777-777777777777';

describe('run_workflow action and workflow_settled trigger', () => {
  test('run_workflow action fills defaults and reuses script comment modes', () => {
    const action = RunWorkflowActionSchema.parse({
      type: 'run_workflow',
      step: 'gate',
      workflowId: WORKFLOW_ID,
    });
    expect(action.phase).toBe('gate');
    expect(action.comment).toBe('always');
    expect(RuleActionSchema.safeParse(action).success).toBe(true);
    expect(
      RunWorkflowActionSchema.safeParse({
        type: 'run_workflow',
        step: 'gate',
        workflowId: WORKFLOW_ID,
        workflowVersion: 2,
        phase: 'effect',
        args: { target: 'main' },
        verdicts: ['approved', 'rejected'],
        comment: 'on_failure',
      }).success,
    ).toBe(true);
    expect(
      RunWorkflowActionSchema.safeParse({
        type: 'run_workflow',
        step: 'gate',
        workflowId: WORKFLOW_ID,
        comment: 'sometimes',
      }).success,
    ).toBe(false);
    expect(
      RunWorkflowActionSchema.safeParse({
        type: 'run_workflow',
        step: 'Bad Step',
        workflowId: WORKFLOW_ID,
      }).success,
    ).toBe(false);
    expect(
      RunWorkflowActionSchema.safeParse({
        type: 'run_workflow',
        step: 'gate',
        workflowId: WORKFLOW_ID,
        verdicts: ['dup', 'dup'],
      }).success,
    ).toBe(false);
    expect(
      RunWorkflowActionSchema.safeParse({
        type: 'run_workflow',
        step: 'gate',
        workflowId: WORKFLOW_ID,
        verdicts: Array.from({ length: 21 }, (_, index) => `v${index}`),
      }).success,
    ).toBe(false);
  });

  test('workflow_settled trigger validates outcomes, verdicts and noVerdict exclusivity', () => {
    const trigger = WorkflowSettledTriggerSchema.parse({
      type: 'workflow_settled',
      step: 'gate',
      outcomes: ['completed', 'failed'],
      statusKey: 'todo',
      verdicts: ['approved'],
    });
    expect(RuleTriggerSchema.safeParse(trigger).success).toBe(true);
    expect(
      WorkflowSettledTriggerSchema.safeParse({
        type: 'workflow_settled',
        step: 'gate',
        outcomes: ['timeout'],
        noVerdict: true,
      }).success,
    ).toBe(true);
    expect(
      WorkflowSettledTriggerSchema.safeParse({
        type: 'workflow_settled',
        step: 'gate',
        outcomes: ['completed'],
        verdicts: ['approved'],
        noVerdict: true,
      }).success,
    ).toBe(false);
    expect(
      WorkflowSettledTriggerSchema.safeParse({
        type: 'workflow_settled',
        step: 'gate',
        outcomes: ['settled'],
      }).success,
    ).toBe(false);
    expect(
      WorkflowSettledTriggerSchema.safeParse({
        type: 'workflow_settled',
        step: 'gate',
        outcomes: [],
      }).success,
    ).toBe(false);
  });

  test('rule schema accepts the new trigger and action together', () => {
    const rule = BoardRuleSchema.parse({
      id: RULE_ID,
      trigger: {
        type: 'workflow_settled',
        step: 'gate',
        outcomes: ['completed'],
        verdicts: ['approved'],
      },
      conditions: [],
      actions: [{ type: 'run_workflow', step: 'followup', workflowId: WORKFLOW_ID }],
      position: 0,
      enabled: true,
    });
    expect(rule.actions[0]?.type).toBe('run_workflow');
  });
});

describe('board preview and flow', () => {
  test('preview body and result include the workflow section', () => {
    expect(
      PreviewBoardRulesBodySchema.safeParse({
        issueId: ISSUE_ID,
        workflowOutcome: 'completed',
        workflowVerdict: 'approved',
        workflowStep: 'gate',
      }).success,
    ).toBe(true);
    expect(
      PreviewBoardRulesBodySchema.safeParse({ issueId: ISSUE_ID, workflowOutcome: 'running' })
        .success,
    ).toBe(false);
    const previewWorkflow = RulePreviewWorkflowSchema.parse({
      ruleId: RULE_ID,
      step: 'gate',
      workflowId: WORKFLOW_ID,
      workflowVersion: 1,
      workflowName: 'Gate',
      phase: 'gate',
      verdicts: ['approved'],
    });
    const preview = BoardRulePreviewSchema.parse({
      ruleId: null,
      matchedRuleIds: [],
      skippedRules: [],
      assignee: null,
      executionProfileId: null,
      targetStatusKey: 'todo',
      finalStatusKey: 'todo',
      addLabelIds: [],
      removeLabelIds: [],
      unassign: false,
      notifications: [],
      stopped: false,
      dispatch: 'none',
      scripts: [],
      workflows: [previewWorkflow],
    });
    expect(preview.workflows?.map((entry) => entry.step)).toEqual(['gate']);
  });

  test('board flow carries workflow branches and new warning kinds', () => {
    const flow = BoardFlowSchema.parse({
      boardId: ISSUE_ID,
      maxConcurrentRuns: null,
      mode: 'flow',
      nodes: [],
      edges: [],
      scripts: [],
      warnings: [
        {
          kind: 'workflow-dead-ref',
          message: 'missing workflow',
          ruleId: RULE_ID,
          step: 'gate',
          workflowId: WORKFLOW_ID,
        },
        {
          kind: 'workflow-duplicate-step',
          message: 'duplicate step',
          step: 'gate',
          ruleIds: [RULE_ID, '00000000-0000-4000-8000-000000000001'],
        },
        {
          kind: 'workflow-missing-branch',
          message: 'missing branch',
          ruleId: RULE_ID,
          step: 'gate',
        },
      ],
      workflows: [
        {
          step: 'gate',
          ruleId: RULE_ID,
          enabled: true,
          phase: 'gate',
          workflowId: WORKFLOW_ID,
          workflowVersion: 1,
          verdicts: ['approved'],
          statusKey: 'todo',
          branches: [
            {
              ruleId: RULE_ID,
              enabled: true,
              outcomes: ['completed'],
              verdicts: ['approved'],
              noVerdict: false,
              fromStatusKey: 'todo',
              toStatusKey: 'done',
              assignTarget: null,
            },
          ],
        },
      ],
    });
    expect(flow.workflows).toHaveLength(1);
    expect(BoardFlowWarningSchema.safeParse({ kind: 'script-dead-ref' }).success).toBe(false);
  });
});
