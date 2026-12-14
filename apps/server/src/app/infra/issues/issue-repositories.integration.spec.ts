import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { recoverIssueExecutions } from '../runtime/recover-issue-executions.ts';
import {
  createBoard,
  type Harness,
  lifecycleWith,
  now,
  orgId,
  suites,
} from './issue-repositories.integration.fixture.ts';

for (const [dialect, makeHarness, tracksOrgs] of suites) {
  describe(`issue repositories (${dialect})`, () => {
    let h: Harness;
    const orgs: string[] = [];

    beforeAll(() => {
      h = makeHarness();
    });

    afterAll(async () => {
      if (tracksOrgs) {
        for (const org of orgs) {
          await h.cleanup(org);
        }
      }
      await h.close();
    });

    function org(label: string): string {
      const id = orgId(label);
      orgs.push(id);
      return id;
    }

    test('issue CRUD, list, children, labels and fire trail append', async () => {
      const owner = org('issue');
      const other = org('issue-other');
      const { boardId } = await createBoard(h, owner, false);
      await createBoard(h, other, false);
      const label = await h.labels.insert({
        id: crypto.randomUUID(),
        orgId: owner,
        title: 'backend',
        color: '#336699',
        createdAt: now(),
        updatedAt: now(),
      });
      const created = now();
      const parent = await h.issues.insert({
        id: crypto.randomUUID(),
        orgId: owner,
        boardId,
        title: 'Parent',
        description: '',
        statusKey: 'todo',
        priority: 2,
        type: 'feature',
        createdByActorId: null,
        labels: [label.id],
        parentIssueId: null,
        startDate: null,
        dueDate: null,
        closedAt: null,
        fireTrail: [],
        sourceId: null,
        workspaceSubpath: null,
        branch: null,
        worktreeOnStatus: null,
        archivedAt: null,
        createdAt: created,
        updatedAt: created,
      });
      const child = await h.issues.insert({
        ...parent,
        id: crypto.randomUUID(),
        title: 'Child',
        parentIssueId: parent.id,
        labels: [],
      });
      expect((await h.issues.findById(owner, parent.id))?.title).toBe('Parent');
      expect(await h.issues.findById(other, parent.id)).toBeUndefined();
      expect((await h.issues.listByOrg(owner)).map((row) => row.id).sort()).toEqual(
        [parent.id, child.id].sort(),
      );
      expect((await h.issues.listChildren(owner, parent.id)).map((row) => row.id)).toEqual([
        child.id,
      ]);
      expect((await h.issues.findById(owner, parent.id))?.labels).toEqual([label.id]);
      await h.issues.clearLabelFromAll(owner, label.id);
      expect((await h.issues.findById(owner, parent.id))?.labels).toEqual([]);
      const entry = {
        agentId: 'agent-1',
        statusKey: 'todo',
        reason: 'rule' as const,
        outcome: 'fired' as const,
        at: now(),
      };
      const updated = await h.issues.update(owner, child.id, { fireTrail: [entry] });
      expect(updated.fireTrail).toEqual([entry]);
      await h.issues.delete(owner, child.id);
      expect(await h.issues.findById(owner, child.id)).toBeUndefined();
      expect(await h.issues.findById(owner, parent.id)).toBeDefined();
    });

    test('board window query filters status, bounds createdAt inclusively and paginates with total', async () => {
      const owner = org('window');
      const { boardId } = await createBoard(h, owner, false);
      const other = await createBoard(h, owner, false);
      const insert = async (board: string, id: string, createdAt: string, statusKey: string) => {
        await h.issues.insert({
          id,
          orgId: owner,
          boardId: board,
          title: id,
          description: '',
          statusKey,
          priority: 3,
          type: 'task',
          createdByActorId: null,
          labels: [],
          parentIssueId: null,
          startDate: null,
          dueDate: null,
          closedAt: null,
          fireTrail: [],
          sourceId: null,
          workspaceSubpath: null,
          branch: null,
          worktreeOnStatus: null,
          archivedAt: null,
          createdAt,
          updatedAt: createdAt,
        });
      };
      await insert(boardId, 'window-a', '2025-05-01T00:59:59.999Z', 'todo');
      await insert(boardId, 'window-b', '2025-05-01T01:00:00.000Z', 'todo');
      await insert(boardId, 'window-c', '2025-05-01T01:30:00.000Z', 'doing');
      await insert(boardId, 'window-d', '2025-05-01T02:00:00.000Z', 'todo');
      await insert(boardId, 'window-e', '2025-05-01T02:00:00.001Z', 'todo');
      await insert(other.boardId, 'window-other', '2025-05-01T01:30:00.000Z', 'todo');

      const window = { boardId, from: '2025-05-01T01:00:00.000Z', to: '2025-05-01T02:00:00.000Z' };

      const bounded = await h.issues.listByBoardWindow(owner, { ...window, limit: 10, offset: 0 });
      expect(bounded.items.map((row) => row.id)).toEqual(['window-b', 'window-c', 'window-d']);
      expect(bounded.total).toBe(3);

      const filtered = await h.issues.listByBoardWindow(owner, {
        ...window,
        statusKey: 'todo',
        limit: 10,
        offset: 0,
      });
      expect(filtered.items.map((row) => row.id)).toEqual(['window-b', 'window-d']);
      expect(filtered.total).toBe(2);

      const page = await h.issues.listByBoardWindow(owner, { ...window, limit: 1, offset: 1 });
      expect(page.items.map((row) => row.id)).toEqual(['window-c']);
      expect(page.total).toBe(3);

      const beyond = await h.issues.listByBoardWindow(owner, { ...window, limit: 10, offset: 9 });
      expect(beyond.items).toEqual([]);
      expect(beyond.total).toBe(3);
    });

    test('board CRUD, statuses, rules and removal guards', async () => {
      const owner = org('board');
      const { boardId, issueId } = await createBoard(h, owner, true);
      const board = await h.boards.findById(owner, boardId);
      expect(board?.statuses.map((status) => status.key)).toEqual(['todo', 'doing', 'done']);
      const renamed = await h.boards.update(owner, boardId, {
        name: 'Renamed',
        updatedAt: now(),
      });
      expect(renamed.name).toBe('Renamed');
      const added = await h.boards.addStatus(owner, boardId, {
        key: 'icebox',
        label: 'Icebox',
        isEntry: true,
      });
      expect(added.key).toBe('icebox');
      const afterAdd = await h.boards.findById(owner, boardId);
      expect(afterAdd?.statuses.filter((status) => status.isEntry).map((s) => s.key)).toEqual([
        'icebox',
      ]);
      await h.boards.updateStatus(owner, boardId, 'icebox', {
        label: 'Cold storage',
        order: 9,
      });
      expect(
        (await h.boards.findById(owner, boardId))?.statuses.find((s) => s.key === 'icebox')?.label,
      ).toBe('Cold storage');
      const rule = await h.boards.saveRule(owner, boardId, {
        trigger: { type: 'status_entered', statusKey: 'doing' },
        conditions: [],
        guards: [],
        actions: [
          { type: 'notify', targets: [{ targetKind: 'org-role', role: 'owner' }], text: 'moved' },
        ],
        position: 0,
        enabled: true,
      });
      expect((await h.boards.findById(owner, boardId))?.rules.map((r) => r.id)).toEqual([
        rule.rule.id,
      ]);
      await expect(h.boards.removeStatus(owner, boardId, 'todo')).rejects.toThrow();
      await h.issues.update(owner, issueId, { statusKey: 'doing' });
      await h.boards.removeStatus(owner, boardId, 'todo');
      expect((await h.boards.findById(owner, boardId))?.statuses.map((s) => s.key)).not.toContain(
        'todo',
      );
      await h.boards.removeRule(owner, boardId, rule.rule.id);
      expect((await h.boards.findById(owner, boardId))?.rules).toEqual([]);
    });

    test('execution reserve, activate, listActive and terminal recovery', async () => {
      const owner = org('exec');
      const { issueId } = await createBoard(h, owner, true);
      const created = now();
      const reserved = await h.executions.reserve({
        id: crypto.randomUUID(),
        orgId: owner,
        issueId,
        agentId: 'agent-1',
        correlationId: `issue:${issueId}:doing:agent-1`,
        requestedStatus: 'doing',
        createdAt: created,
        updatedAt: created,
      });
      expect(reserved.state).toBe('reserved');
      expect((await h.executions.findActiveByIssue(owner, issueId))?.id).toBe(reserved.id);
      const activated = await h.executions.activate(owner, reserved.id, 'run-1', now());
      expect(activated?.state).toBe('active');
      expect((await h.executions.listActive(owner)).map((row) => row.id)).toEqual([reserved.id]);
      expect(
        await recoverIssueExecutions({
          orgId: owner,
          executions: h.executions,
          lifecycle: lifecycleWith('completed'),
        }),
      ).toBe(1);
      expect(await h.executions.findActiveByIssue(owner, issueId)).toBeNull();
      expect((await h.executions.findById(owner, reserved.id))?.state).toBe('released');
    });

    test('cross-org isolation keeps equal ids apart', async () => {
      const first = org('iso-a');
      const second = org('iso-b');
      const boardOne = await createBoard(h, first, false);
      const boardTwo = await createBoard(h, second, false);
      expect(await h.boards.findById(second, boardOne.boardId)).toBeUndefined();
      expect((await h.boards.findById(first, boardOne.boardId))?.orgId).toBe(first);
      expect((await h.boards.findById(second, boardTwo.boardId))?.orgId).toBe(second);
      const sharedIssueId = crypto.randomUUID();
      const created = now();
      const issueOf = (owner: string, boardId: string) => ({
        id: sharedIssueId,
        orgId: owner,
        boardId,
        title: `Issue ${owner}`,
        description: '',
        statusKey: 'todo',
        priority: 3 as const,
        type: 'task' as const,
        createdByActorId: null,
        labels: [],
        parentIssueId: null,
        startDate: null,
        dueDate: null,
        closedAt: null,
        fireTrail: [],
        sourceId: null,
        workspaceSubpath: null,
        branch: null,
        worktreeOnStatus: null,
        archivedAt: null,
        createdAt: created,
        updatedAt: created,
      });
      await h.issues.insert(issueOf(first, boardOne.boardId));
      await h.issues.insert(issueOf(second, boardTwo.boardId));
      expect((await h.issues.findById(first, sharedIssueId))?.title).toBe(`Issue ${first}`);
      expect((await h.issues.findById(second, sharedIssueId))?.title).toBe(`Issue ${second}`);
      expect((await h.issues.listByOrg(first)).every((row) => row.orgId === first)).toBe(true);
      expect((await h.issues.listByOrg(second)).every((row) => row.orgId === second)).toBe(true);
    });

    test('concurrent board transitions keep a single entry status', async () => {
      const owner = org('board-race');
      const { boardId } = await createBoard(h, owner, false);
      const [one, two] = await Promise.all([
        h.boards.addStatus(owner, boardId, { key: 'one', label: 'One', isEntry: true }),
        h.boards.addStatus(owner, boardId, { key: 'two', label: 'Two', isEntry: true }),
      ]);
      expect([one.key, two.key].sort()).toEqual(['one', 'two']);
      const board = await h.boards.findById(owner, boardId);
      expect(board?.statuses.filter((status) => status.isEntry)).toHaveLength(1);
      expect(board?.statuses).toHaveLength(5);
    });

    test('concurrent execution activates have one winner', async () => {
      const owner = org('exec-race');
      const { issueId } = await createBoard(h, owner, true);
      const created = now();
      const reserved = await h.executions.reserve({
        id: crypto.randomUUID(),
        orgId: owner,
        issueId,
        agentId: 'agent-1',
        correlationId: `issue:${issueId}:doing:agent-1`,
        requestedStatus: 'doing',
        createdAt: created,
        updatedAt: created,
      });
      const [a, b] = await Promise.all([
        h.executions.activate(owner, reserved.id, 'run-a', now()),
        h.executions.activate(owner, reserved.id, 'run-b', now()),
      ]);
      const winners = [a, b].filter((row): row is IssueExecution => row !== null);
      expect(winners).toHaveLength(1);
      const final = await h.executions.findById(owner, reserved.id);
      expect(final?.state).toBe('active');
      expect(['run-a', 'run-b']).toContain(final?.runId ?? '');
    });
  });
}
