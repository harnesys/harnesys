import type { Database } from 'bun:sqlite';
import { expect } from 'bun:test';
import type { Kysely } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export function expectWaveOneExport(
  artifact: Database,
  counts: ReadonlyMap<string, number>,
  orgId: string,
): void {
  expect(counts.get('actors')).toBe(3);
  expect(counts.get('department_members')).toBe(1);
  expect(counts.get('issue_assignments')).toBe(1);
  expect(counts.get('escalation_policies')).toBe(1);
  expect(counts.get('escalation_steps')).toBe(1);
  expect(counts.get('escalation_events')).toBe(1);
  expect(counts.get('thread_members')).toBe(2);
  expect(counts.get('thread_read_states')).toBe(1);
  expect(artifact.query("SELECT status FROM actors WHERE id = 'actor-departed'").get()).toEqual({
    status: 'departed',
  });
  expect(
    artifact.query("SELECT department_id FROM issue_boards WHERE id = 'board-1'").get(),
  ).toEqual({ department_id: 'dept-1' });
  expect(
    artifact.query('SELECT recipient_actor_id, kind FROM notifications WHERE id = ?').get(orgId),
  ).toEqual({ recipient_actor_id: 'actor-user', kind: 'mention' });
  expect(
    artifact
      .query('SELECT target_actor_id, decided_by_actor_id FROM approvals WHERE id = ?')
      .get(orgId),
  ).toEqual({ target_actor_id: 'actor-user', decided_by_actor_id: 'actor-user' });
  expect(
    artifact.query('SELECT created_by_actor_id FROM board_rules WHERE id = ?').get(orgId),
  ).toEqual({ created_by_actor_id: 'actor-user' });
}

export async function expectWaveOneImport(db: Kysely<OrgDB>, orgId: string): Promise<void> {
  expect(
    await db
      .selectFrom('actors')
      .select('status')
      .where('org_id', '=', orgId)
      .where('id', '=', 'actor-departed')
      .executeTakeFirst(),
  ).toEqual({ status: 'departed' });
  expect(
    await db
      .selectFrom('department_members')
      .select(['department_id', 'actor_id', 'role'])
      .where('org_id', '=', orgId)
      .execute(),
  ).toEqual([{ department_id: 'dept-1', actor_id: 'actor-user', role: 'lead' }]);
  expect(
    await db
      .selectFrom('thread_read_states')
      .select(['thread_id', 'actor_id'])
      .where('org_id', '=', orgId)
      .execute(),
  ).toEqual([{ thread_id: 'thread-1', actor_id: 'actor-user' }]);
}
