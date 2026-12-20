import { describe, expect, test } from 'bun:test';
import type { BoardRuleInput, WorkflowRun } from '@harnesys/contracts';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import { resolveFire } from '../../domain/issue/resolve-fire.ts';
import { issue as engineIssue, refs } from '../../domain/issue/rule-engine.fixtures.ts';
import {
  FakeWorkflowLookup,
  FakeWorkflowStartPort,
  harness,
  issueRecord,
} from './board-workflow-run.service.spec.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';
const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
const RULE_RUN = '11111111-1111-4111-8111-111111111111';
const RULE_PASS = '22222222-2222-4222-8222-222222222222';
const RULE_FAIL = '33333333-3333-4333-8333-333333333333';

function record(
  rule: Omit<BoardRuleInput, 'position'>,
  id: string,
  position: number,
): BoardRuleRecord {
  return {
    ...rule,
    id,
    position,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

const s10Refs = refs({ statusExists: (key) => ['review', 'done', 'blocked'].includes(key) });

const RULES: BoardRuleRecord[] = [
  record(
    {
      trigger: { type: 'status_entered', statusKey: 'review' },
      conditions: [],
      guards: [],
      actions: [
        {
          type: 'run_workflow',
          step: 'audit',
          workflowId: WORKFLOW_ID,
          args: { scope: 'card' },
          verdicts: ['pass', 'reject'],
          phase: 'gate',
          comment: 'always',
        },
      ],
      enabled: true,
    },
    RULE_RUN,
    0,
  ),
  record(
    {
      trigger: {
        type: 'workflow_settled',
        step: 'audit',
        statusKey: 'review',
        outcomes: ['completed'],
        verdicts: ['pass'],
      },
      conditions: [],
      guards: [],
      actions: [{ type: 'set_status', statusKey: 'done' }],
      enabled: true,
    },
    RULE_PASS,
    1,
  ),
  record(
    {
      trigger: {
        type: 'workflow_settled',
        step: 'audit',
        statusKey: 'review',
        outcomes: ['failed', 'timeout', 'cancelled'],
      },
      conditions: [],
      guards: [],
      actions: [{ type: 'set_status', statusKey: 'blocked' }],
      enabled: true,
    },
    RULE_FAIL,
    2,
  ),
];

describe('S10 synthetic board: rule runs workflow, branches on verdict', () => {
  test('run_workflow gate schedules a workflow, blocks the card, then workflow_settled branches by verdict', async () => {
    const resolved = resolveFire({
      rules: RULES,
      event: { type: 'status_entered', statusKey: 'review' },
      issue: engineIssue({ statusKey: 'review' }),
      refs: s10Refs,
      explicitAssignee: null,
      hasOpenBlockers: false,
    });
    expect(resolved.workflowRuns).toEqual([
      {
        ruleId: RULE_RUN,
        step: 'audit',
        workflowId: WORKFLOW_ID,
        workflowVersion: undefined,
        args: { scope: 'card' },
        verdicts: ['pass', 'reject'],
        phase: 'gate',
        comment: 'always',
      },
    ]);

    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: issueRecord({ statusKey: 'review' }),
      board: { id: 'board-1', name: 'Board' },
      requests: resolved.workflowRuns,
      sourceToken: 's10',
    });
    expect(await h.service.gateBlockReason(ORG, issueRecord({ statusKey: 'review' }))).toContain(
      'workflow gate audit is still running',
    );
    h.start.finish('completed', { verdict: 'pass', children: [] });
    const settled = await h.service.handleRunSettled({
      orgId: ORG,
      runId: [...h.start.runs.keys()][0] as string,
      run: [...h.start.runs.values()][0] as WorkflowRun,
    });
    expect(settled).toMatchObject({ outcome: 'completed', verdict: 'pass' });

    const passBranch = resolveFire({
      rules: RULES,
      event: {
        type: 'workflow_settled',
        step: 'audit',
        statusKey: 'review',
        outcome: settled?.outcome ?? 'failed',
        verdict: settled?.verdict ?? undefined,
      },
      issue: engineIssue({ statusKey: 'review' }),
      refs: s10Refs,
      explicitAssignee: null,
      hasOpenBlockers: false,
    });
    expect(passBranch.finalStatusKey).toBe('done');
    expect(passBranch.matchedRuleIds).toEqual([RULE_PASS]);

    const failBranch = resolveFire({
      rules: RULES,
      event: {
        type: 'workflow_settled',
        step: 'audit',
        statusKey: 'review',
        outcome: 'failed',
      },
      issue: engineIssue({ statusKey: 'review' }),
      refs: s10Refs,
      explicitAssignee: null,
      hasOpenBlockers: false,
    });
    expect(failBranch.finalStatusKey).toBe('blocked');
    expect(failBranch.matchedRuleIds).toEqual([RULE_FAIL]);
  });

  test('effect workflow neither blocks dispatch nor requires a settlement branch', async () => {
    const rule = record(
      {
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_workflow',
            step: 'sync',
            workflowId: WORKFLOW_ID,
            phase: 'effect',
            comment: 'never',
          },
        ],
        enabled: true,
      },
      RULE_RUN,
      0,
    );
    const resolved = resolveFire({
      rules: [rule],
      event: { type: 'status_entered', statusKey: 'review' },
      issue: engineIssue({ statusKey: 'review' }),
      refs: s10Refs,
      explicitAssignee: null,
      hasOpenBlockers: false,
    });
    expect(resolved.workflowRuns[0]?.phase).toBe('effect');
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: issueRecord({ statusKey: 'review' }),
      board: { id: 'board-1', name: 'Board' },
      requests: resolved.workflowRuns,
      sourceToken: 's10-effect',
    });
    expect(await h.service.hasActiveGate(ORG, 'issue-1')).toBe(false);
  });
});
