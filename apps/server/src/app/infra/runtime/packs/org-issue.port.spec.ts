import { describe, expect, test } from 'bun:test';
import type { ActorRef, IssuePublic, IssueScriptRunPublic } from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import { OrgIssuePort } from './org-issue.port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const ACTOR: ActorRef = {
  id: 'actor-1',
  kind: 'agent',
  displayName: 'Worker',
  handle: 'worker',
  avatar: 'data:image/png;base64,QUJDREVGQUJDREVGQUJDREVG',
  color: '#123456',
  status: 'active',
};

const KEPT_KEYS = ['displayName', 'handle', 'id', 'kind'];

function issuePublic(id: string, over: Partial<IssuePublic> = {}): IssuePublic {
  return {
    id,
    boardId: 'board-1',
    title: `Card ${id}`,
    description: 'body',
    statusKey: 'todo',
    priority: 2,
    type: 'task',
    assigneeActorId: 'actor-1',
    assigneeKind: 'agent',
    assignee: ACTOR,
    assignedBy: ACTOR,
    assignedAt: '2026-01-01T00:00:00.000Z',
    createdBy: { ...ACTOR, kind: 'user', handle: null },
    dispatch: {
      kind: 'agent',
      actorId: 'actor-1',
      agentId: 'agent-9',
      state: 'running',
      runId: null,
    },
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    worktree: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...over,
  };
}

function port(deps: Record<string, { execute: (request: never) => Promise<unknown> }>) {
  return new OrgIssuePort({
    listSources: { execute: async () => ({ sources: [] }) },
    ...deps,
  } as never);
}

function expectNoAvatars(payload: unknown) {
  const serialized = JSON.stringify(payload);
  expect(serialized).not.toContain('avatar');
  expect(serialized).not.toContain('base64');
}

function expectCanonicalRef(ref: unknown) {
  expect(Object.keys(ref as object).sort()).toEqual(KEPT_KEYS);
  expect(ref).toEqual({
    id: 'actor-1',
    kind: (ref as ActorRef).kind,
    displayName: 'Worker',
    handle: (ref as ActorRef).handle,
  });
}

describe('OrgIssuePort tool payloads (W3-4)', () => {
  test('issue_get: serialized detail carries no avatar in issue, subtasks or actor refs', async () => {
    const res = await port({
      getIssue: {
        execute: async () => ({
          issue: issuePublic('issue-1'),
          subtasks: [issuePublic('issue-2', { archivedAt: null })],
          comments: [],
          dependencies: [],
          dependents: [],
          attachments: [],
          rules: [],
        }),
      },
    }).get(SCOPE, 'issue-1');
    expectNoAvatars(res);
    expectCanonicalRef(res.issue.assignee);
    expectCanonicalRef(res.issue.assignedBy);
    expectCanonicalRef(res.issue.createdBy);
    expectCanonicalRef(res.subtasks[0]?.assignedBy);
    expect(res.issue.assigneeAgentId).toBe('agent-9');
  });

  test('issue_get: carries the watchdog watch and the last escalation event', async () => {
    const escalation = { policyName: 'Stage SLA 2/5 min', nextStepAt: '2026-01-01T00:02:00.000Z' };
    const lastEscalation = {
      policyName: 'Stage SLA 2/5 min',
      stepPosition: 1,
      actionKind: 'set_status',
    };
    const res = await port({
      getIssue: {
        execute: async () => ({
          issue: issuePublic('issue-1'),
          subtasks: [],
          comments: [],
          dependencies: [],
          dependents: [],
          attachments: [],
          rules: [],
          escalation,
          lastEscalation,
        }),
      },
    }).get(SCOPE, 'issue-1');
    expect(res.escalation?.policyName).toBe(escalation.policyName);
    expect(res.escalation?.nextStepAt).toBe(escalation.nextStepAt);
    expect(res.lastEscalation?.policyName).toBe(lastEscalation.policyName);
    expect(res.lastEscalation?.stepPosition).toBe(lastEscalation.stepPosition);
    expect(res.lastEscalation?.actionKind).toBe('set_status');
  });

  test('issue_get: carries script runs for diagnostics', async () => {
    const scriptRun: IssueScriptRunPublic = {
      id: '99999999-9999-4999-8999-999999999999',
      step: 'lint',
      ruleId: '88888888-8888-4888-8888-888888888888',
      phase: 'gate',
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      exitCode: 0,
      durationMs: 12,
      summary: 'ok',
      diagnostics: null,
      stdoutTail: '{"verdict":"pass"}',
      stderrTail: null,
      cwd: '/work',
      createdAt: '2026-01-01T00:00:00.000Z',
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:00:00.012Z',
    };
    const res = await port({
      getIssue: {
        execute: async () => ({
          issue: issuePublic('issue-1'),
          subtasks: [],
          comments: [],
          dependencies: [],
          dependents: [],
          attachments: [],
          rules: [],
          scriptRuns: [scriptRun],
        }),
      },
    }).get(SCOPE, 'issue-1');
    expect(res.scriptRuns).toEqual([scriptRun]);
  });

  test('issue_create echo: no avatar, fireSuppressed survives', async () => {
    const suppression = {
      blockers: [{ id: 'blocker-1', title: 'Blocked card' }],
      message: 'waiting for blockers',
    };
    const res = await port({
      createIssue: {
        execute: async () => ({
          issue: issuePublic('issue-1'),
          fireSuppressed: suppression,
        }),
      },
    }).create(SCOPE, { boardId: 'board-1', title: 'Card' });
    expectNoAvatars(res);
    expectCanonicalRef(res.assignee);
    expect(res.fireSuppressed).toEqual(suppression);
  });

  test('issue_update echo: no avatar in the echoed issue', async () => {
    const res = await port({
      updateIssue: {
        execute: async () => issuePublic('issue-1', { assignee: null, assignedBy: null }),
      },
    }).update(SCOPE, 'issue-1', { title: 'Renamed' });
    expectNoAvatars(res);
    expect(res.assignee).toBeNull();
    expect(res.assignedBy).toBeNull();
  });

  test('issue_move echo: no avatar, ruleTrace and fireSuppressed survive', async () => {
    const ruleTrace = { ruleId: 'rule-9', matchedRuleIds: ['rule-9'], skippedRules: [] };
    const suppression = {
      blockers: [{ id: 'blocker-1', title: 'Blocked card' }],
      message: 'waiting for blockers',
    };
    const res = await port({
      updateStatus: {
        execute: async () => ({
          ...issuePublic('issue-1'),
          ruleTrace,
          fireSuppressed: suppression,
        }),
      },
    }).move(SCOPE, 'issue-1', { to: 'doing' });
    expectNoAvatars(res);
    expectCanonicalRef(res.assignee);
    expect(res.ruleTrace).toEqual(ruleTrace);
    expect(res.fireSuppressed).toEqual(suppression);
  });

  test('issue_assign, archive and redispatch echoes: no avatar', async () => {
    const assigned = await port({
      assignIssue: { execute: async () => ({ issue: issuePublic('issue-1') }) },
    }).assign(SCOPE, 'issue-1', { target: { kind: 'actor', actorId: 'actor-1' } });
    expectNoAvatars(assigned);
    expectCanonicalRef(assigned.assignedBy);

    const archived = await port({
      setIssueArchive: {
        execute: async () => ({
          issue: issuePublic('issue-1', { archivedAt: '2026-01-03T00:00:00.000Z' }),
        }),
      },
    }).archive(SCOPE, 'issue-1', true);
    expectNoAvatars(archived);

    const redispatchRequests: unknown[] = [];
    const redispatched = await port({
      redispatchIssue: {
        execute: async (request: unknown) => {
          redispatchRequests.push(request);
          return {
            issue: issuePublic('issue-1'),
            outcome: 'thread-busy',
            retryAt: '2026-01-01T00:10:00.000Z',
            message: 'the issue thread is busy',
          };
        },
      },
    }).redispatch(SCOPE, 'issue-1');
    expectNoAvatars(redispatched);
    expect(redispatched.issue.assigneeAgentId).toBe('agent-9');
    expect(redispatched.outcome).toBe('thread-busy');
    expect(redispatched.retryAt).toBe('2026-01-01T00:10:00.000Z');
    expect(redispatched.message).toBe('the issue thread is busy');
    expect(redispatchRequests).toEqual([
      { orgId: 'org-1', issueId: 'issue-1', actorAgentId: 'agent-1', body: {} },
    ]);
  });

  test('issue_list rows: no avatar, canonical refs, derived assigneeAgentId kept', async () => {
    const rows = await port({
      listIssues: {
        execute: async () => ({ items: [issuePublic('issue-1'), issuePublic('issue-2')] }),
      },
    }).list(SCOPE);
    expectNoAvatars(rows);
    for (const row of rows) {
      expectCanonicalRef(row.assignee);
      expectCanonicalRef(row.assignedBy);
      expectCanonicalRef(row.createdBy);
      expect(row.assigneeAgentId).toBe('agent-9');
    }
  });

  test('issue read rows carry the run-host source path instead of the source id', async () => {
    const rows = await port({
      listIssues: {
        execute: async () => ({ items: [issuePublic('issue-1', { sourceId: 'source-9' })] }),
      },
      listSources: {
        execute: async () => ({
          sources: [
            {
              id: 'source-9',
              name: 'Repo',
              path: '/srv/repo',
              pathKind: 'local',
              vcs: { defaultBranch: 'main' },
            },
          ],
        }),
      },
    }).list(SCOPE);
    expect(rows[0]?.sourcePath).toBe('/srv/repo');
    expect(rows[0]?.sourceName).toBe('Repo');
    expect(JSON.stringify(rows)).not.toContain('source-9');
  });
  test('addSourceAttachment without sourceRoot snapshots from the run root', async () => {
    let captured: Record<string, unknown> | undefined;
    const res = await port({
      addSourceAttachment: {
        execute: async (request: never) => {
          captured = request as Record<string, unknown>;
          return {
            id: 'att-1',
            issueId: 'issue-1',
            kind: 'file',
            name: 'note.md',
            mediaType: 'text/markdown',
            kindMedia: 'file',
            sizeBytes: 4,
            sourceId: null,
            sourcePath: null,
            createdAt: '2026-01-01T00:00:00.000Z',
          };
        },
      },
    }).addSourceAttachment(SCOPE, 'issue-1', { filePath: 'note.md' });
    expect(captured?.threadId).toBe('thread-1');
    expect(captured?.body).toEqual({ filePath: 'note.md' });
    expect(res.kind).toBe('file');
    expect(res.sourceRoot).toBeNull();
  });

});
