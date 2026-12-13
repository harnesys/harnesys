import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { IssueVerdictBody } from '@harnesys/contracts';
import {
  IssueValidationException,
  IssueVerdictRequiresActiveRunException,
  IssueVerdictSettledException,
} from '../../domain/issue/issue.error.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { MemoryIssueExecutions } from './issue-execution.fake.ts';
import {
  type RecordIssueVerdictRequest,
  RecordIssueVerdictUseCase,
} from './record-issue-verdict.use-case.ts';

const ORG = 'org-1';
const ISSUE = 'issue-1';
const RUN = 'run-1';
const AGENT = 'agent-1';
const NOW = '2026-12-13T00:00:00.000Z';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

class FakeComments {
  readonly requests: unknown[] = [];
  failure: Error | null = null;

  async execute(request: unknown) {
    this.requests.push(request);
    if (this.failure !== null) {
      throw this.failure;
    }
    return { items: [{ id: 'comment-1' }] };
  }
}

function execution(parts: Partial<IssueExecution> = {}): IssueExecution {
  return {
    id: 'exec-1',
    orgId: ORG,
    issueId: ISSUE,
    runId: RUN,
    agentId: AGENT,
    worktreeId: null,
    correlationId: 'corr-1',
    leaseEpoch: 1,
    state: 'active',
    requestedStatus: 'review',
    ruleId: null,
    profileId: null,
    verdict: null,
    outcome: null,
    stopReason: null,
    settledAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function body(parts: Partial<IssueVerdictBody> = {}): IssueVerdictBody {
  return { issueId: ISSUE, verdict: 'approved', ...parts };
}

function harness(row: IssueExecution | null) {
  const executions = new MemoryIssueExecutions();
  if (row !== null) {
    executions.rows.set(row.id, row);
  }
  const comments = new FakeComments();
  const useCase = new RecordIssueVerdictUseCase(executions, comments as never, new SilentLogger());
  return { useCase, executions, comments };
}

function request(overrides: Partial<RecordIssueVerdictRequest> = {}): RecordIssueVerdictRequest {
  return {
    orgId: ORG,
    issueId: ISSUE,
    runId: RUN,
    actorAgentId: AGENT,
    body: body(),
    ...overrides,
  };
}

describe('RecordIssueVerdictUseCase', () => {
  test('no execution for the run is a typed requires-active-run error', async () => {
    const { useCase } = harness(null);
    await expect(useCase.execute(request())).rejects.toBeInstanceOf(
      IssueVerdictRequiresActiveRunException,
    );
  });

  test('a run owned by another agent is a typed requires-active-run error', async () => {
    const { useCase } = harness(execution());
    await expect(useCase.execute(request({ actorAgentId: 'agent-2' }))).rejects.toBeInstanceOf(
      IssueVerdictRequiresActiveRunException,
    );
  });

  test('a run of another issue is a typed requires-active-run error', async () => {
    const { useCase } = harness(execution());
    await expect(
      useCase.execute(request({ issueId: 'issue-2', body: body({ issueId: 'issue-2' }) })),
    ).rejects.toBeInstanceOf(IssueVerdictRequiresActiveRunException);
  });

  test('a body issue mismatch is rejected before any lookup', async () => {
    const { useCase, comments } = harness(execution());
    await expect(
      useCase.execute(request({ body: body({ issueId: 'issue-2' }) })),
    ).rejects.toBeInstanceOf(IssueValidationException);
    expect(comments.requests).toHaveLength(0);
  });

  test('a reserved execution is not an active run for the verdict', async () => {
    const { useCase } = harness(execution({ state: 'reserved' }));
    await expect(useCase.execute(request())).rejects.toBeInstanceOf(
      IssueVerdictRequiresActiveRunException,
    );
  });

  test('a released or settled execution is a typed settled error', async () => {
    const released = harness(execution({ state: 'released' }));
    await expect(released.useCase.execute(request())).rejects.toBeInstanceOf(
      IssueVerdictSettledException,
    );
    const settled = harness(execution({ outcome: 'completed', settledAt: NOW }));
    await expect(settled.useCase.execute(request())).rejects.toBeInstanceOf(
      IssueVerdictSettledException,
    );
  });

  test('records the verdict and posts the note as an agent comment', async () => {
    const { useCase, executions, comments } = harness(execution({ state: 'handoff' }));
    const result = await useCase.execute(request({ body: body({ note: ' looks good ' }) }));
    expect(result).toEqual({
      issueId: ISSUE,
      runId: RUN,
      verdict: 'approved',
      recordedAt: expect.any(String),
      notePosted: true,
      commentId: 'comment-1',
    });
    expect(executions.rows.get('exec-1')?.verdict).toBe('approved');
    expect(comments.requests).toEqual([
      {
        orgId: ORG,
        issueId: ISSUE,
        authorType: 'agent',
        authorAgentId: AGENT,
        body: { body: 'looks good' },
      },
    ]);
  });

  test('a failed note leaves the committed verdict standing', async () => {
    const { useCase, executions, comments } = harness(execution());
    comments.failure = new Error('comment store unavailable');
    const result = await useCase.execute(request({ body: body({ note: 'approved note' }) }));
    expect(result.notePosted).toBe(false);
    expect(result.commentId).toBeUndefined();
    expect(executions.rows.get('exec-1')?.verdict).toBe('approved');
  });

  test('the last verdict in one run wins', async () => {
    const { useCase, executions } = harness(execution());
    await useCase.execute(request());
    const second = await useCase.execute(request({ body: body({ verdict: 'rejected' }) }));
    expect(second.verdict).toBe('rejected');
    expect(executions.rows.get('exec-1')?.verdict).toBe('rejected');
  });
});
