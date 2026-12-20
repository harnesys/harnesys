import type { OrgSession } from '../persistence-provider.ts';
import { providerAt, uniqueId } from './postgres-persistence-provider.fixture.ts';
import type { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

export const WAVE1_ROUNDTRIP_NOW = '2026-12-03T00:00:00.000Z';

export interface Wave1RoundTripIds {
  orgId: string;
  userId: string;
  userActorId: string;
  agentId: string;
  agentActorId: string;
  unitId: string;
  boardId: string;
  issueId: string;
  threadId: string;
}

export class Wave1RoundTripHarness {
  readonly ids: Wave1RoundTripIds;
  provider!: PostgresPersistenceProvider;
  session!: OrgSession;

  constructor(databaseUrl: string) {
    const orgId = uniqueId('wave1-rt');
    this.ids = {
      orgId,
      userId: uniqueId('wave1-user-ref'),
      userActorId: uniqueId('wave1-user-actor'),
      agentId: uniqueId('wave1-agent'),
      agentActorId: uniqueId('wave1-agent-actor'),
      unitId: uniqueId('wave1-unit'),
      boardId: uniqueId('wave1-board'),
      issueId: uniqueId('wave1-issue'),
      threadId: uniqueId('wave1-thread'),
    };
    this.provider = providerAt(databaseUrl);
  }

  async open(): Promise<void> {
    this.session = await this.provider.openOrg(this.ids.orgId);
    await this.seedBase();
  }

  async close(): Promise<void> {
    const db = this.session.kysely;
    for (const table of [
      'issue_workflow_runs',
      'workflow_events',
      'workflow_artifacts',
      'workflow_human_tasks',
      'workflow_step_attempts',
      'workflow_steps',
      'workflow_run_amendments',
      'workflow_runs',
      'workflow_versions',
      'workflow_definitions',
      'workflow_templates',
      'thread_message_queue',
      'thread_read_states',
      'thread_members',
      'escalation_events',
      'escalation_steps',
      'escalation_seed_state',
      'escalation_policies',
      'issue_assignments',
      'notifications',
      'approvals',
      'issue_script_runs',
      'issue_comments',
      'issues',
      'board_rules',
      'board_statuses',
      'issue_boards',
      'department_members',
      'agents',
      'departments',
      'threads',
      'actors',
    ] as const) {
      await db.deleteFrom(table).where('org_id', '=', this.ids.orgId).execute();
    }
    await db.deleteFrom('orgs').where('id', '=', this.ids.orgId).execute();
    await this.provider.onModuleDestroy();
  }

  private async seedBase(): Promise<void> {
    const db = this.session.kysely;
    const {
      orgId,
      userId,
      userActorId,
      agentId,
      agentActorId,
      unitId,
      boardId,
      issueId,
      threadId,
    } = this.ids;
    await db
      .insertInto('orgs')
      .values({
        id: orgId,
        name: 'Wave 1 round trip',
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('agents')
      .values({
        org_id: orgId,
        id: agentId,
        name: 'Wave 1 Agent',
        role: 'coder',
        instructions: '',
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('actors')
      .values([
        {
          org_id: orgId,
          id: userActorId,
          kind: 'user',
          ref_id: userId,
          display_name: 'Wave User',
          handle: 'wave-user',
          avatar: null,
          color: null,
          status: 'active',
          listed: 1,
          created_at: WAVE1_ROUNDTRIP_NOW,
          updated_at: WAVE1_ROUNDTRIP_NOW,
        },
        {
          org_id: orgId,
          id: agentActorId,
          kind: 'agent',
          ref_id: agentId,
          display_name: 'Wave 1 Agent',
          handle: 'wave-agent',
          avatar: null,
          color: null,
          status: 'active',
          listed: 1,
          created_at: WAVE1_ROUNDTRIP_NOW,
          updated_at: WAVE1_ROUNDTRIP_NOW,
        },
      ])
      .execute();
    await db
      .insertInto('departments')
      .values({
        org_id: orgId,
        id: unitId,
        name: 'Wave 1 Unit',
        kind: 'team',
        description: 'round-trip unit',
        parent_id: null,
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('issue_boards')
      .values({
        id: boardId,
        org_id: orgId,
        name: 'Wave 1 Board',
        description: '',
        color: '#6366f1',
        icon: 'kanban-square',
        status: 'active',
        archived_at: null,
        department_id: unitId,
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('issues')
      .values({
        id: issueId,
        org_id: orgId,
        board_id: boardId,
        title: 'Wave 1 issue',
        description: '',
        status_key: 'todo',
        priority: 3,
        type: 'task',
        assignee_actor_id: userActorId,
        assigned_by_actor_id: userActorId,
        assigned_at: WAVE1_ROUNDTRIP_NOW,
        created_by_actor_id: userActorId,
        labels: '[]',
        parent_issue_id: null,
        due_date: null,
        closed_at: null,
        fire_trail: '[]',
        blocked_reason: null,
        retry_at: null,
        source_id: null,
        workspace_subpath: null,
        worktree_base_branch: null,
        branch: null,
        worktree_on_status: null,
        archived_at: null,
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('threads')
      .values({
        id: threadId,
        org_id: orgId,
        title: 'Wave 1 thread',
        kind: 'group',
        visibility: 'members',
        dm_key: null,
        auto_reply_agent_id: null,
        policy: '{"version":2}',
        last_thread_seq: 0,
        conversation_count: 0,
        parent_thread_id: null,
        fork_at: null,
        inherited_event_count: '0',
        metadata: '{}',
        issue_id: null,
        run_profile_id: null,
        run_directory: null,
        workspace_ref: null,
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
  }
}
