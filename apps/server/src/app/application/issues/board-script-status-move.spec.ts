import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import {
  assignedIssue,
  buildHarness,
  moveBody,
  NOW,
  ORG_ID,
  openIssues,
} from './update-issue-status.fixtures.ts';

function gateRule(): BoardRuleRecord {
  return {
    id: 'rule-gate',
    trigger: { type: 'status_entered', statusKey: 'in_progress' },
    conditions: [],
    guards: [],
    actions: [
      {
        type: 'run_script',
        step: 'validate',
        script: { command: 'true', shell: 'bash', timeoutS: 5 },
        verdicts: ['ok'],
        phase: 'gate',
        comment: 'always',
      },
    ],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

describe('UpdateIssueStatusUseCase script gates', () => {
  test('moving into a gate column records the pending gate block and schedules the script', async () => {
    const cancelled: unknown[][] = [];
    const scheduled: unknown[] = [];
    const scripts = {
      hasActiveGate: async () => false,
      gateBlockReason: async () => null,
      cancelForIssue: async (...args: unknown[]) => {
        cancelled.push(args);
      },
      schedule: async (input: unknown) => {
        scheduled.push(input);
        return [];
      },
    };
    const h = await buildHarness({
      issues: openIssues(),
      dependencies: [],
      rules: [gateRule()],
      scripts,
    });
    const result = await h.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({ statusKey: 'in_progress' }),
    });
    expect(result.statusKey).toBe('in_progress');
    expect(result.blockedReason).toContain('script gate validate');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]?.[2]).toMatchObject({
      phase: 'gate',
      reason: 'card moved from backlog to in_progress',
      discard: true,
    });
    expect(scheduled).toHaveLength(1);
  });

  test('moving out of a waiting column cancels the active gate with the real source column', async () => {
    const cancelled: unknown[][] = [];
    const scripts = {
      hasActiveGate: async () => false,
      gateBlockReason: async () => null,
      cancelForIssue: async (...args: unknown[]) => {
        cancelled.push(args);
      },
      schedule: async () => [],
    };
    const h = await buildHarness({
      issues: [assignedIssue('todo', 'agent-1')],
      dependencies: [],
      scripts,
    });
    await h.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({ statusKey: 'done' }),
    });
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]?.[2]).toMatchObject({
      phase: 'gate',
      reason: 'card moved from todo to done',
      discard: true,
    });
  });
});
