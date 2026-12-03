import type { Database } from 'bun:sqlite';
import { type Kysely, sql } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { clearPostgresOrg } from './org-artifact-reader.ts';

export async function seedOrg(db: Kysely<OrgDB>, orgId: string, name: string): Promise<void> {
  await clearPostgresOrg(db, orgId);
  const now = new Date().toISOString();
  await db
    .insertInto('orgs')
    .values({ id: orgId, name, created_at: now, updated_at: now })
    .execute();
  await db
    .insertInto('agents')
    .values([
      {
        org_id: orgId,
        id: 'agent-1',
        name: 'Agent One',
        role: 'worker',
        instructions: 'first',
        model: 'model-a',
        level: 'top',
        placement: '{"prefer":"any"}',
        status: 'active',
        created_at: now,
        updated_at: now,
      },
      {
        org_id: orgId,
        id: 'agent-2',
        name: 'Agent Two',
        role: 'worker',
        instructions: 'second',
        model: 'model-b',
        level: 'top',
        placement: '{"prefer":"any"}',
        status: 'active',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('issue_boards')
    .values({
      id: 'board-1',
      org_id: orgId,
      name: 'Board',
      description: '',
      color: '#6366f1',
      icon: 'kanban-square',
      status: 'active',
      archived_at: null,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await db
    .insertInto('issues')
    .values([
      {
        id: 'issue-1',
        org_id: orgId,
        board_id: 'board-1',
        title: 'Issue One',
        description: '',
        status_key: 'todo',
        priority: 3,
        type: 'task',
        labels: '[]',
        fire_trail: '[]',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'issue-2',
        org_id: orgId,
        board_id: 'board-1',
        title: 'Issue Two',
        description: '',
        status_key: 'todo',
        priority: 3,
        type: 'task',
        labels: '[]',
        parent_issue_id: 'issue-1',
        fire_trail: '[]',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('threads')
    .values([
      {
        id: 'thread-1',
        org_id: orgId,
        title: 'Thread One',
        issue_id: 'issue-1',
        auto_reply_agent_id: 'agent-1',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'thread-2',
        org_id: orgId,
        title: 'Thread Two',
        parent_thread_id: 'thread-1',
        auto_reply_agent_id: 'agent-2',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('runs')
    .values([
      {
        run_id: 'run-1',
        org_id: orgId,
        thread_id: 'thread-1',
        agent_id: 'agent-1',
        agent_name: 'Agent One',
        status: 'queued',
        created_at: now,
        updated_at: now,
      },
      {
        run_id: 'run-2',
        org_id: orgId,
        thread_id: 'thread-2',
        agent_id: 'agent-2',
        agent_name: 'Agent Two',
        status: 'queued',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('run_events')
    .values({
      org_id: orgId,
      thread_id: 'thread-1',
      thread_seq: 1,
      run_id: 'run-1',
      seq: 1,
      type: 'message',
      timestamp: 1,
    })
    .execute();
  await db
    .insertInto('nodes')
    .values({
      org_id: orgId,
      id: 'node-1',
      name: 'Node One',
      role: 'relay',
      status: 'online',
      enrolled_at: now,
      docker_available: true,
    })
    .execute();
  await db
    .insertInto('llm_providers')
    .values({
      org_id: orgId,
      id: 'provider-1',
      name: 'Provider One',
      driver: 'openai',
      headers: '{}',
      enabled: false,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await db
    .insertInto('knowledge_chunks')
    .values({
      id: `${orgId}-chunk-1`,
      org_id: orgId,
      source_id: 'source-1',
      uri: 'docs/one.md',
      text: 'knowledge text',
      embedding: Buffer.from([1, 2, 3]),
      updated_at: now,
    })
    .execute();
  await db
    .insertInto('secrets')
    .values({
      org_id: orgId,
      key: 'secret-one',
      ciphertext: Buffer.from([4, 5]),
      iv: Buffer.from([6]),
      tag: Buffer.from([7]),
      created_at: now,
      updated_at: now,
    })
    .execute();
  await sql`
    INSERT INTO actors
      (org_id, id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
    VALUES
      (${orgId}, 'actor-user', 'user', 'user-1', 'Alice', NULL, NULL, NULL, 'active', 1, ${now}, ${now}),
      (${orgId}, 'actor-agent', 'agent', 'agent-1', 'Agent One', NULL, NULL, NULL, 'active', 1, ${now}, ${now}),
      (${orgId}, 'actor-departed', 'agent', 'agent-gone', 'Gone Agent', NULL, NULL, NULL, 'departed', 1, ${now}, ${now})
  `.execute(db);
  await sql`
    INSERT INTO departments (org_id, id, name, kind, description, parent_id, created_at, updated_at)
    VALUES (${orgId}, 'dept-1', 'Platform', 'department', '', NULL, ${now}, ${now})
  `.execute(db);
  await sql`
    INSERT INTO department_members (org_id, department_id, actor_id, role, is_primary, joined_at)
    VALUES (${orgId}, 'dept-1', 'actor-user', 'lead', 1, ${now})
  `.execute(db);
  await sql`
    UPDATE issue_boards SET department_id = 'dept-1' WHERE org_id = ${orgId} AND id = 'board-1'
  `.execute(db);
  await sql`
    UPDATE issues
    SET assignee_actor_id = 'actor-user',
        assigned_by_actor_id = 'actor-user',
        assigned_at = ${now},
        created_by_actor_id = 'actor-user'
    WHERE org_id = ${orgId} AND id = 'issue-1'
  `.execute(db);
  await sql`
    INSERT INTO issue_assignments
      (id, org_id, issue_id, from_actor_id, to_actor_id, by_actor_id, reason, rule_id,
       escalation_event_id, note, created_at)
    VALUES (${orgId}, ${orgId}, 'issue-1', NULL, 'actor-user', 'actor-user', 'manual', NULL, NULL, NULL, ${now})
  `.execute(db);
  await sql`
    INSERT INTO issue_comments
      (id, org_id, issue_id, author_type, author_agent_id, body, created_at, author_actor_id)
    VALUES (${orgId}, ${orgId}, 'issue-1', 'human', NULL, 'hello', ${now}, 'actor-user')
  `.execute(db);
  await sql`
    INSERT INTO board_rules
      (id, org_id, board_id, name, trigger_type, trigger_payload, conditions, guards, actions,
       position, enabled, created_by_user_id, created_by_actor_id, created_at, updated_at)
    VALUES (${orgId}, ${orgId}, 'board-1', NULL, 'status_entered', '{}', '[]', '[]', '[]',
            0, 1, NULL, 'actor-user', ${now}, ${now})
  `.execute(db);
  await sql`
    INSERT INTO thread_members (org_id, thread_id, actor_id, role, joined_at)
    VALUES
      (${orgId}, 'thread-1', 'actor-user', 'owner', ${now}),
      (${orgId}, 'thread-1', 'actor-agent', 'member', ${now})
  `.execute(db);
  await sql`
    INSERT INTO thread_read_states (org_id, thread_id, actor_id, last_seen_at, muted_at)
    VALUES (${orgId}, 'thread-1', 'actor-user', ${now}, NULL)
  `.execute(db);
  await sql`
    INSERT INTO notifications
      (id, org_id, channel, title, text, fields_json, read_at, created_at, source_instance_id,
       recipient_actor_id, kind, source_kind, source_id, dedupe_key, delivered_at)
    VALUES (${orgId}, ${orgId}, 'inbox', 'Mention', 'You were mentioned', '[]', NULL, ${now}, NULL,
            'actor-user', 'mention', 'thread', 'thread-1', 'mention:thread-1:actor-user', NULL)
  `.execute(db);
  await sql`
    INSERT INTO approvals
      (id, org_id, run_id, agent_id, thread_id, interrupt_id, kind, question, options, context,
       status, decided_by, decided_at, decision_seq, resume_state, target_actor_id,
       decided_by_actor_id, created_at)
    VALUES (${orgId}, ${orgId}, 'run-1', 'agent-1', NULL, 'interrupt-1', 'permission', 'Allow?',
            '[]', '{}', 'pending', NULL, NULL, 0, 'pending', 'actor-user', 'actor-user', ${now})
  `.execute(db);
  await sql`
    INSERT INTO escalation_policies
      (id, org_id, department_id, name, event, enabled, effective_from, created_at, updated_at)
    VALUES (${orgId}, ${orgId}, 'dept-1', 'Unassigned', 'issue.unassigned', 1, ${now}, ${now}, ${now})
  `.execute(db);
  await sql`
    INSERT INTO escalation_steps
      (id, org_id, policy_id, position, after_minutes, target_kind, target_id, action_kind, action_config)
    VALUES (${orgId}, ${orgId}, ${orgId}, 1, 120, 'subject-lead', NULL, 'notify', '{}')
  `.execute(db);
  await sql`
    INSERT INTO escalation_events
      (id, org_id, policy_id, policy_name, step_id, step_position, subject_kind, subject_id,
       anchor_at, state, attempts, action_kind, target_actor_id, detail, last_error, claimed_at, finished_at)
    VALUES (${orgId}, ${orgId}, ${orgId}, 'Unassigned', ${orgId}, 1, 'issue', 'issue-1',
            ${now}, 'done', 1, 'notify', 'actor-user', NULL, NULL, ${now}, ${now})
  `.execute(db);
}

export function tableCounts(artifact: Database): Map<string, number> {
  const counts = new Map<string, number>();
  const tables = artifact
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  for (const table of tables) {
    if (table.name.includes('knowledge_chunks_fts')) {
      continue;
    }
    const row = artifact.query(`SELECT COUNT(*) AS count FROM "${table.name}"`).get() as {
      count: number;
    };
    counts.set(table.name, row.count);
  }
  return counts;
}

export async function countTargetRows(
  db: Kysely<OrgDB>,
  table: string,
  scope: string,
  orgId: string,
): Promise<number> {
  const result = await sql<{ count: number }>`
    SELECT COUNT(*)::int AS count
    FROM ${sql.table(table)}
    WHERE ${sql.ref(scope)} = ${orgId}
  `.execute(db);
  return result.rows[0]?.count ?? 0;
}
