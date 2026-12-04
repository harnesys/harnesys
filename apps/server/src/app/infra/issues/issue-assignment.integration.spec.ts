import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  createBoard,
  type Harness,
  now,
  orgId,
  suites,
} from './issue-repositories.integration.fixture.ts';

for (const [dialect, makeHarness, tracksOrgs] of suites) {
  describe(`issue assignment ledger (${dialect})`, () => {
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

    test('writes the issue snapshot and one ledger row per change, then clears on unassign', async () => {
      const owner = org('assignment');
      const { issueId } = await createBoard(h, owner, true);
      const created = now();
      const session = await h.provider.openOrg(owner);
      await session.kysely
        .insertInto('actors')
        .values([
          {
            id: 'actor-user-1',
            org_id: owner,
            kind: 'user',
            ref_id: 'user-1',
            display_name: 'Ada',
            handle: 'ada',
            avatar: null,
            color: null,
            status: 'active',
            listed: 1,
            created_at: created,
            updated_at: created,
          },
          {
            id: 'actor-agent-1',
            org_id: owner,
            kind: 'agent',
            ref_id: 'agent-1',
            display_name: 'Coder',
            handle: 'coder',
            avatar: null,
            color: null,
            status: 'active',
            listed: 1,
            created_at: created,
            updated_at: created,
          },
        ])
        .execute();

      const assignedAt = now();
      const assigned = await h.assignments.write({
        orgId: owner,
        issueId,
        fromActorId: null,
        toActorId: 'actor-agent-1',
        byActorId: 'actor-user-1',
        reason: 'manual',
        at: assignedAt,
      });
      expect(assigned.to?.id).toBe('actor-agent-1');
      expect(assigned.by?.id).toBe('actor-user-1');
      const issue = await h.issues.findById(owner, issueId);
      expect(issue?.assigneeAgentId).toBe('agent-1');
      expect(issue?.assigneeActorId).toBe('actor-agent-1');
      expect(issue?.assignee?.displayName).toBe('Coder');
      expect(issue?.assignedByActorId).toBe('actor-user-1');
      expect(issue?.assignedAt).toBe(assignedAt);
      expect(await h.assignments.countOpenAssignments(owner, ['actor-agent-1'])).toEqual([
        { actorId: 'actor-agent-1', count: 1 },
      ]);

      await h.assignments.write({
        orgId: owner,
        issueId,
        fromActorId: 'actor-agent-1',
        toActorId: null,
        byActorId: 'actor-user-1',
        reason: 'manual',
        at: now(),
      });
      const cleared = await h.issues.findById(owner, issueId);
      expect(cleared?.assigneeActorId).toBeNull();
      expect(cleared?.assignee).toBeNull();
      expect(cleared?.assignedByActorId).toBeNull();
      expect(cleared?.assignedAt).toBeNull();
      const ledger = await h.assignments.listByIssue(owner, issueId);
      expect(ledger).toHaveLength(2);
      expect(ledger[0]).toMatchObject({ fromActorId: null, toActorId: 'actor-agent-1' });
      expect(ledger[1]).toMatchObject({ fromActorId: 'actor-agent-1', toActorId: null });
      expect(await h.assignments.countOpenAssignments(owner, ['actor-agent-1'])).toEqual([]);
    });
  });
}
