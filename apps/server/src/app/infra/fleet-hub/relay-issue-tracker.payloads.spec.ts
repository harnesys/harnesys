import { describe, expect, test } from 'bun:test';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import { ACTOR_REF, record, SCOPE } from './relay-issue-tracker.fixtures.ts';
import { RelayIssueTrackerPort } from './relay-issue-tracker.port.ts';

const KEPT_KEYS = ['displayName', 'handle', 'id', 'kind'];
const RULE_TRACE = { ruleId: null, matchedRuleIds: [], skippedRules: [] };

const avatarRow = record({
  id: 'r-seed',
  assigneeKind: 'agent',
  assigneeActorId: 'actor-9',
  assigneeAgentId: 'agent-9',
  assignee: ACTOR_REF,
  assignedBy: ACTOR_REF,
  createdBy: { ...ACTOR_REF, kind: 'user', handle: null },
  dispatch: {
    kind: 'agent',
    actorId: 'actor-9',
    agentId: 'agent-9',
    state: 'running',
    runId: null,
  },
});

function relayResponding(result: unknown, seen: string[] = []) {
  return new RelayIssueTrackerPort({
    relayUrl: 'http://relay.invalid',
    orgId: 'org-1',
    token: 'token-1',
    runId: 'run-1',
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { operation: WorkerOrgOperation };
      seen.push(payload.operation.kind);
      return new Response(JSON.stringify({ result }), { status: 200 });
    }) as typeof fetch,
  });
}

function expectNoAvatars(payload: unknown) {
  const serialized = JSON.stringify(payload);
  expect(serialized).not.toContain('avatar');
  expect(serialized).not.toContain('base64');
}

describe('relay issue tool payloads (W3-4)', () => {
  test('issue.get detail (issue and subtasks) carries no avatar; refs keep canonical keys', async () => {
    const seen: string[] = [];
    const relay = relayResponding(
      {
        issue: avatarRow,
        comments: [],
        subtasks: [avatarRow],
        dependencies: [],
        dependents: [],
        attachments: [],
        rules: [],
      },
      seen,
    );
    const res = await relay.get(SCOPE, 'r-seed');
    expect(seen).toEqual(['issue.get']);
    expectNoAvatars(res);
    expect(Object.keys(res.issue.assignee ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(Object.keys(res.issue.assignedBy ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(Object.keys(res.issue.createdBy ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(res.subtasks[0]?.createdBy).toMatchObject({ id: 'actor-9', displayName: 'Worker' });
  });

  test('create/update/move/assign/archive/redispatch echoes carry no avatar', async () => {
    const seen: string[] = [];
    const echo = new RelayIssueTrackerPort({
      relayUrl: 'http://relay.invalid',
      orgId: 'org-1',
      token: 'token-1',
      runId: 'run-1',
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const payload = JSON.parse(String(init?.body)) as { operation: WorkerOrgOperation };
        seen.push(payload.operation.kind);
        let result: unknown = avatarRow;
        if (
          payload.operation.kind === 'issue.create' ||
          payload.operation.kind === 'issue.assign'
        ) {
          result = { issue: avatarRow };
        }
        if (payload.operation.kind === 'issue.status') {
          result = { ...avatarRow, ruleTrace: RULE_TRACE };
        }
        return new Response(JSON.stringify({ result }), { status: 200 });
      }) as typeof fetch,
    });
    const created = await echo.create(SCOPE, { boardId: 'board-1', title: 'Card' });
    expectNoAvatars(created);
    expect(Object.keys(created.assignee ?? {}).sort()).toEqual(KEPT_KEYS);
    const moved = await echo.move(SCOPE, 'r-seed', { to: 'doing' });
    expectNoAvatars(moved);
    expect(moved.ruleTrace).toEqual(RULE_TRACE);
    expectNoAvatars(await echo.update(SCOPE, 'r-seed', { title: 'Renamed' }));
    expectNoAvatars(
      await echo.assign(SCOPE, 'r-seed', { target: { kind: 'actor', actorId: 'actor-9' } }),
    );
    expectNoAvatars(await echo.archive(SCOPE, 'r-seed', true));
    expectNoAvatars(await echo.redispatch(SCOPE, 'r-seed'));
    expect(seen).toEqual([
      'issue.create',
      'issue.status',
      'issue.update',
      'issue.assign',
      'issue.archive',
      'issue.redispatch',
    ]);
  });

  test('list rows from the hub come back without avatar', async () => {
    const relay = relayResponding({ items: [avatarRow, avatarRow] });
    const rows = await relay.list(SCOPE);
    expectNoAvatars(rows);
    expect(Object.keys(rows[0]?.assignee ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(Object.keys(rows[0]?.createdBy ?? {}).sort()).toEqual(KEPT_KEYS);
  });
});
