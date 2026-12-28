import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { buildHarness, moveBody, NOW, ORG_ID, openIssues } from './update-issue-status.fixtures.ts';

const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';

function workflowGateRule(): BoardRuleRecord {
  return {
    id: 'rule-gate',
    trigger: { type: 'status_entered', statusKey: 'in_progress' },
    conditions: [],
    guards: [],
    actions: [
      {
        type: 'run_workflow',
        step: 'audit',
        workflowId: WORKFLOW_ID,
        verdicts: ['pass', 'reject'],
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

describe('UpdateIssueStatusUseCase workflow gates', () => {
  test('schedules the workflow gate before emitting the issue event', async () => {
    const trace: string[] = [];
    const events = new (class extends IssueEventsPort {
      subscribe(): () => void {
        return () => {};
      }
      emit(_orgId: string, event: { type: string }): void {
        if (event.type === 'issue') {
          trace.push('issue-event');
        }
      }
    })();
    const workflows = {
      hasActiveGate: async () => false,
      gateBlockReason: async () => null,
      cancelForIssue: async () => {
        trace.push('cancel');
      },
      schedule: async (input: { issue: { statusKey: string } }) => {
        expect(input.issue.statusKey).toBe('in_progress');
        trace.push('workflow-schedule');
        return [];
      },
    };
    const h = await buildHarness({
      issues: openIssues(),
      dependencies: [],
      rules: [workflowGateRule()],
      workflows,
      events,
    });

    const result = await h.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({ statusKey: 'in_progress' }),
    });

    expect(result.statusKey).toBe('in_progress');
    expect(result.blockedReason).toContain('workflow gate audit is waiting to run in in_progress');
    expect(trace).toEqual(['cancel', 'workflow-schedule', 'issue-event']);
  });
});
