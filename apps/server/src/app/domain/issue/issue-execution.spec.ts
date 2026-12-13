import { describe, expect, test } from 'bun:test';
import {
  decideIssueReservation,
  explainIssueHandoffBlock,
  type IssueExecution,
  isIssueSelfHandoff,
  issueExecutionCorrelationId,
  issueHandoffBlockers,
  reconcileIssueExecution,
} from './issue-execution.ts';

function execution(
  partial: Partial<IssueExecution> & Pick<IssueExecution, 'correlationId'>,
): IssueExecution {
  return {
    id: 'exec-1',
    orgId: 'org-1',
    issueId: 'issue-1',
    runId: null,
    agentId: 'agent-1',
    worktreeId: null,
    leaseEpoch: 1,
    state: 'reserved',
    requestedStatus: 'in_progress',
    ruleId: null,
    profileId: null,
    createdAt: 't0',
    updatedAt: 't0',
    ...partial,
  };
}

describe('issue-execution helpers', () => {
  test('correlation id is stable', () => {
    expect(issueExecutionCorrelationId('iss-1', 'in_progress', 'ag-1')).toBe(
      'issue:iss-1:in_progress:ag-1',
    );
  });

  test('reservation is idempotent for same correlation and conflicts otherwise', () => {
    const existing = execution({
      correlationId: 'issue:iss-1:in_progress:ag-1',
      state: 'active',
      runId: 'run-1',
    });
    expect(
      decideIssueReservation({
        existing,
        correlationId: 'issue:iss-1:in_progress:ag-1',
        handoffObservation: null,
        checkHandoff: false,
      }),
    ).toEqual({ kind: 'idempotent', execution: existing });
    expect(
      decideIssueReservation({
        existing,
        correlationId: 'issue:iss-1:in_review:ag-2',
        handoffObservation: null,
        checkHandoff: false,
      }).kind,
    ).toBe('conflict');
  });

  test('blocks dirty/unpushed handoff and releases terminal runs', () => {
    const blockers = issueHandoffBlockers({
      hasActiveExecution: false,
      dirty: true,
      unpushed: true,
    });
    expect(explainIssueHandoffBlock(blockers)).toContain('uncommitted changes');
    expect(
      decideIssueReservation({
        existing: null,
        correlationId: 'issue:iss-1:in_review:ag-2',
        handoffObservation: { dirty: false, unpushed: true },
        checkHandoff: true,
      }).kind,
    ).toBe('handoff-blocked');
    expect(
      reconcileIssueExecution({
        execution: execution({
          correlationId: 'c',
          state: 'active',
          runId: 'run-1',
        }),
        runStatus: 'completed',
      }),
    ).toEqual({ kind: 'release', reason: 'terminal-run' });
  });

  test('a live run of the same agent moving the card to another column is a self handoff', () => {
    const live = execution({
      correlationId: 'issue:iss-1:todo:ag-1',
      agentId: 'ag-1',
      state: 'active',
      runId: 'run-1',
      requestedStatus: 'todo',
    });
    expect(
      isIssueSelfHandoff({ execution: live, actorAgentId: 'ag-1', targetStatusKey: 'in_progress' }),
    ).toBe(true);
    expect(
      isIssueSelfHandoff({ execution: live, actorAgentId: 'ag-1', targetStatusKey: 'todo' }),
    ).toBe(false);
  });

  test('a handoff needs the live run of the acting agent', () => {
    const live = execution({
      correlationId: 'issue:iss-1:todo:ag-1',
      agentId: 'ag-1',
      state: 'active',
      runId: 'run-1',
      requestedStatus: 'todo',
    });
    expect(
      isIssueSelfHandoff({ execution: live, actorAgentId: 'ag-2', targetStatusKey: 'in_progress' }),
    ).toBe(false);
    expect(
      isIssueSelfHandoff({
        execution: { ...live, runId: null, state: 'reserved' },
        actorAgentId: 'ag-1',
        targetStatusKey: 'in_progress',
      }),
    ).toBe(false);
    expect(
      isIssueSelfHandoff({ execution: null, actorAgentId: 'ag-1', targetStatusKey: 'in_progress' }),
    ).toBe(false);
  });

  test('a reserved or handoff marker without a run is released at startup', () => {
    expect(
      reconcileIssueExecution({
        execution: execution({
          correlationId: 'issue:iss-1:todo:ag-1',
          state: 'handoff',
          runId: null,
        }),
        runStatus: null,
        startup: true,
      }),
    ).toEqual({ kind: 'release', reason: 'reserved-stale' });
    expect(
      reconcileIssueExecution({
        execution: execution({
          correlationId: 'issue:iss-1:todo:ag-1',
          state: 'handoff',
          runId: 'run-1',
        }),
        runStatus: 'running',
        startup: true,
      }),
    ).toEqual({ kind: 'keep' });
  });
});
