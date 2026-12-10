import { describe, expect, test } from 'bun:test';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import type { CapabilityScope, IssueRecord } from 'harnesys';
import { RelayIssueTrackerPort } from './relay-issue-tracker.port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const ISSUE = {
  id: 'issue-1',
  boardId: 'board-1',
  title: 'Card',
  statusKey: 'todo',
  clientKey: 'k-1',
  assignee: null,
  assignedBy: null,
  createdBy: null,
} as IssueRecord;

function relay(created: boolean): RelayIssueTrackerPort {
  return new RelayIssueTrackerPort({
    relayUrl: 'http://relay.invalid',
    orgId: 'org-1',
    token: 'token-1',
    runId: 'run-1',
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { operation: WorkerOrgOperation };
      expect(payload.operation.kind).toBe('issue.create');
      return new Response(JSON.stringify({ result: { issue: ISSUE, created } }), { status: 200 });
    }) as typeof fetch,
  });
}

describe('relay issue.create created flag', () => {
  test('forwards created:false for a clientKey duplicate and created:true for a fresh card', async () => {
    const duplicate = await relay(false).create(SCOPE, {
      boardId: 'board-1',
      title: 'Card',
      clientKey: 'k-1',
    });
    expect(duplicate.created).toBe(false);
    expect(duplicate.clientKey).toBe('k-1');
    const fresh = await relay(true).create(SCOPE, { boardId: 'board-1', title: 'Card' });
    expect(fresh.created).toBe(true);
  });
});
