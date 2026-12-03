import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import { loadSqliteArtifactCatalog } from './org-sqlite-catalog.ts';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-12-03T10:00:00.000Z';
const homes: string[] = [];

afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function tempDb(): { db: Database; path: string } {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-wave1-artifact-'));
  homes.push(home);
  const path = join(home, 'org.db');
  const db = new Database(path, { create: true });
  ensureOrgSchema((sql) => {
    db.exec(sql);
  });
  return { db, path };
}

describe('org artifact Wave 1 catalog', () => {
  test('every Wave 1 table and actor column is part of the artifact schema', () => {
    const { db } = tempDb();
    try {
      const catalog = loadSqliteArtifactCatalog(db);
      for (const table of [
        'actors',
        'department_members',
        'issue_assignments',
        'escalation_policies',
        'escalation_steps',
        'escalation_events',
        'thread_members',
        'thread_read_states',
      ]) {
        expect(catalog.has(table)).toBe(true);
      }
      for (const column of [
        'recipient_actor_id',
        'kind',
        'source_kind',
        'source_id',
        'dedupe_key',
        'delivered_at',
      ]) {
        expect(catalog.get('notifications')?.columns).toContain(column);
      }
      for (const column of ['target_actor_id', 'decided_by_actor_id']) {
        expect(catalog.get('approvals')?.columns).toContain(column);
      }
      expect(catalog.get('board_rules')?.columns).toContain('created_by_actor_id');
      expect(catalog.get('issue_boards')?.columns).toContain('department_id');
      expect(catalog.get('issue_comments')?.columns).toContain('author_actor_id');
      expect(catalog.get('threads')?.columns).toContain('visibility');
      expect(catalog.get('threads')?.columns).toContain('dm_key');
      expect(catalog.get('threads')?.columns).not.toContain('last_read_at');
      expect(catalog.has('thread_agents')).toBe(false);
      expect(catalog.get('issues')?.columns).not.toContain('assignee_agent_id');
    } finally {
      db.close();
    }
  });

  test('snapshot preserves Wave 1 rows, actor tombstones and foreign keys', () => {
    const { db: source, path: sourcePath } = tempDb();
    const snapshotPath = `${sourcePath}.snapshot`;
    seedWave1(source);
    source.exec(`VACUUM INTO '${snapshotPath}'`);
    source.close();

    const target = new Database(snapshotPath, { readonly: true });
    try {
      expect(target.query('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]);
      expect(target.query('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(target.query('SELECT COUNT(*) AS count FROM actors').get()).toEqual({ count: 3 });
      expect(target.query("SELECT status FROM actors WHERE id = 'actor-departed'").get()).toEqual({
        status: 'departed',
      });
      expect(target.query('SELECT COUNT(*) AS count FROM department_members').get()).toEqual({
        count: 1,
      });
      expect(
        target.query("SELECT department_id FROM issue_boards WHERE id = 'board-1'").get(),
      ).toEqual({ department_id: 'dept-1' });
      expect(target.query('SELECT COUNT(*) AS count FROM issue_assignments').get()).toEqual({
        count: 1,
      });
      expect(target.query('SELECT COUNT(*) AS count FROM escalation_policies').get()).toEqual({
        count: 1,
      });
      expect(target.query('SELECT COUNT(*) AS count FROM escalation_steps').get()).toEqual({
        count: 1,
      });
      expect(target.query('SELECT COUNT(*) AS count FROM escalation_events').get()).toEqual({
        count: 1,
      });
      expect(target.query('SELECT COUNT(*) AS count FROM thread_members').get()).toEqual({
        count: 2,
      });
      expect(target.query('SELECT COUNT(*) AS count FROM thread_read_states').get()).toEqual({
        count: 1,
      });
      expect(target.query('SELECT recipient_actor_id, kind FROM notifications').get()).toEqual({
        recipient_actor_id: 'actor-user',
        kind: 'mention',
      });
      expect(
        target.query('SELECT target_actor_id, decided_by_actor_id FROM approvals').get(),
      ).toEqual({ target_actor_id: 'actor-user', decided_by_actor_id: 'actor-user' });
      expect(target.query('SELECT created_by_actor_id FROM board_rules').get()).toEqual({
        created_by_actor_id: 'actor-user',
      });
      expect(target.query('SELECT author_actor_id FROM issue_comments').get()).toEqual({
        author_actor_id: 'actor-user',
      });
      expect(target.query('SELECT visibility, dm_key FROM threads').get()).toEqual({
        visibility: 'org',
        dm_key: null,
      });
    } finally {
      target.close();
    }
  });
});

function seedWave1(db: Database): void {
  db.query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
    ORG_ID,
    'Wave One',
    NOW,
    NOW,
  );
  const actors: Array<{
    id: string;
    kind: string;
    refId: string;
    displayName: string;
    status: string;
  }> = [
    { id: 'actor-user', kind: 'user', refId: 'user-1', displayName: 'Alice', status: 'active' },
    { id: 'actor-agent', kind: 'agent', refId: 'agent-1', displayName: 'Coder', status: 'active' },
    {
      id: 'actor-departed',
      kind: 'agent',
      refId: 'agent-2',
      displayName: 'Gone',
      status: 'departed',
    },
  ];
  for (const { id, kind, refId, displayName, status } of actors) {
    db.query(
      `INSERT INTO actors
        (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?)`,
    ).run(id, ORG_ID, kind, refId, displayName, status, 1, NOW, NOW);
  }
  db.query(
    'INSERT INTO departments (id, org_id, name, kind, description, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)',
  ).run('dept-1', ORG_ID, 'Platform', 'department', '', NOW, NOW);
  db.query(
    'INSERT INTO department_members (org_id, department_id, actor_id, role, is_primary, joined_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(ORG_ID, 'dept-1', 'actor-user', 'lead', 1, NOW);
  db.query(
    `INSERT INTO issue_boards
      (id, org_id, name, description, color, icon, status, archived_at, department_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  ).run('board-1', ORG_ID, 'Platform board', '', '#6366f1', 'box', 'active', 'dept-1', NOW, NOW);
  db.query(
    `INSERT INTO issues
      (id, org_id, board_id, title, description, status_key, priority, type, assignee_actor_id,
       assigned_by_actor_id, assigned_at, created_by_actor_id, labels, fire_trail, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?)`,
  ).run(
    'issue-1',
    ORG_ID,
    'board-1',
    'Wave one issue',
    '',
    'todo',
    3,
    'task',
    'actor-user',
    'actor-user',
    NOW,
    'actor-user',
    NOW,
    NOW,
  );
  db.query(
    `INSERT INTO issue_assignments
      (id, org_id, issue_id, from_actor_id, to_actor_id, by_actor_id, reason, rule_id,
       escalation_event_id, note, created_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, NULL, NULL, NULL, ?)`,
  ).run('assignment-1', ORG_ID, 'issue-1', 'actor-user', 'actor-user', 'manual', NOW);
  db.query(
    'INSERT INTO issue_comments (id, org_id, issue_id, author_type, author_agent_id, body, created_at, author_actor_id) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
  ).run('comment-1', ORG_ID, 'issue-1', 'human', 'hello', NOW, 'actor-user');
  db.query(
    `INSERT INTO board_rules
      (id, org_id, board_id, name, trigger_type, trigger_payload, conditions, guards, actions,
       position, enabled, created_by_user_id, created_by_actor_id, created_at, updated_at)
     VALUES (?, ?, ?, NULL, 'status_entered', '{}', '[]', '[]', '[]', 0, 1, NULL, ?, ?, ?)`,
  ).run('rule-1', ORG_ID, 'board-1', 'actor-user', NOW, NOW);
  db.query(
    `INSERT INTO threads
      (id, org_id, title, kind, visibility, dm_key, policy, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, '{"version":1}', ?, ?)`,
  ).run('thread-1', ORG_ID, 'Wave one thread', 'group', 'org', NOW, NOW);
  db.query(
    'INSERT INTO thread_members (org_id, thread_id, actor_id, role, joined_at) VALUES (?, ?, ?, ?, ?)',
  ).run(ORG_ID, 'thread-1', 'actor-user', 'owner', NOW);
  db.query(
    'INSERT INTO thread_members (org_id, thread_id, actor_id, role, joined_at) VALUES (?, ?, ?, ?, ?)',
  ).run(ORG_ID, 'thread-1', 'actor-agent', 'member', NOW);
  db.query(
    'INSERT INTO thread_read_states (org_id, thread_id, actor_id, last_seen_at, muted_at) VALUES (?, ?, ?, ?, NULL)',
  ).run(ORG_ID, 'thread-1', 'actor-user', NOW);
  db.query(
    `INSERT INTO notifications
      (id, org_id, channel, title, text, fields_json, read_at, created_at, source_instance_id,
       recipient_actor_id, kind, source_kind, source_id, dedupe_key, delivered_at)
     VALUES (?, ?, ?, ?, ?, '[]', NULL, ?, NULL, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    'notification-1',
    ORG_ID,
    'inbox',
    'Mention',
    'You were mentioned',
    NOW,
    'actor-user',
    'mention',
    'thread',
    'thread-1',
    'mention:thread-1:actor-user',
  );
  db.query(
    `INSERT INTO approvals
      (id, org_id, run_id, agent_id, thread_id, interrupt_id, kind, question, options, context,
       status, decided_by, decided_at, decision_seq, resume_state, target_actor_id,
       decided_by_actor_id, created_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, '[]', '{}', 'pending', NULL, NULL, 0, 'pending', ?, ?, ?)`,
  ).run(
    'approval-1',
    ORG_ID,
    'run-1',
    'agent-1',
    'interrupt-1',
    'permission',
    'Allow?',
    'actor-user',
    'actor-user',
    NOW,
  );
  db.query(
    `INSERT INTO escalation_policies
      (id, org_id, department_id, name, event, enabled, effective_from, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  ).run('policy-1', ORG_ID, 'dept-1', 'Unassigned', 'issue.unassigned', NOW, NOW, NOW);
  db.query(
    `INSERT INTO escalation_steps
      (id, org_id, policy_id, position, after_minutes, target_kind, target_id, action_kind, action_config)
     VALUES (?, ?, ?, 1, 120, ?, NULL, 'notify', '{}')`,
  ).run('step-1', ORG_ID, 'policy-1', 'subject-lead');
  db.query(
    `INSERT INTO escalation_events
      (id, org_id, policy_id, policy_name, step_id, step_position, subject_kind, subject_id,
       anchor_at, state, attempts, action_kind, target_actor_id, detail, last_error, claimed_at, finished_at)
     VALUES (?, ?, ?, ?, ?, 1, 'issue', ?, ?, 'done', 1, 'notify', ?, NULL, NULL, ?, ?)`,
  ).run(
    'event-1',
    ORG_ID,
    'policy-1',
    'Unassigned',
    'step-1',
    'issue-1',
    NOW,
    'actor-user',
    NOW,
    NOW,
  );
}
