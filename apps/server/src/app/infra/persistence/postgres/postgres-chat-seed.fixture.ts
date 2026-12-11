import type { PersistenceProvider } from '../persistence-provider.ts';

export interface SeedChatInput {
  orgId: string;
  agentId: string;
  threadId: string;
  providerId: string;
  modelId: string;
  providerName?: string;
  modelName?: string;
  agentName?: string;
  catalog?: boolean;
}

export async function seedChat(provider: PersistenceProvider, input: SeedChatInput): Promise<void> {
  const session = await provider.openOrg(input.orgId);
  const now = new Date().toISOString();
  const providerName = input.providerName ?? 'test';
  const modelName = input.modelName ?? 'test-model';
  if (input.catalog !== false) {
    await session.kysely
      .insertInto('llm_providers')
      .values({
        org_id: input.orgId,
        id: input.providerId,
        name: providerName,
        driver: 'openai',
        api_url: null,
        api_key: 'test-key',
        headers: '{}',
        enabled: true,
        created_at: now,
        updated_at: now,
      })
      .execute();
    await session.kysely
      .insertInto('llm_models')
      .values({
        org_id: input.orgId,
        id: input.modelId,
        provider_id: input.providerId,
        name: modelName,
        kind: 'chat',
        metadata: JSON.stringify({
          context_length: 128000,
          pricing: { prompt: '0.0000025', completion: '0.00001' },
        }),
        created_at: now,
        updated_at: now,
      })
      .execute();
  }
  await session.kysely
    .insertInto('agents')
    .values({
      org_id: input.orgId,
      id: input.agentId,
      name: input.agentName ?? 'Coder',
      role: 'coder',
      instructions: 'You are a test agent.',
      config: JSON.stringify({
        packs: { core: true },
        graphJson: {
          nodes: {
            start: { type: 'core:start' },
            think: { type: 'llm:generate', prompt: 'main', messages: '$state.messages' },
            end: { type: 'core:end' },
          },
          edges: [
            { from: 'start', to: 'think' },
            { from: 'think', to: 'end' },
          ],
        },
      }),
      created_at: now,
      updated_at: now,
    })
    .execute();
  await session.kysely
    .insertInto('threads')
    .values({
      id: input.threadId,
      org_id: input.orgId,
      title: 'Chat',
      created_at: now,
      updated_at: now,
    })
    .execute();
  const agentActorId = crypto.randomUUID();
  await session.kysely
    .insertInto('actors')
    .values({
      id: agentActorId,
      org_id: input.orgId,
      kind: 'agent',
      ref_id: input.agentId,
      display_name: input.agentName ?? 'Coder',
      status: 'active',
      listed: 0,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await session.kysely
    .insertInto('thread_members')
    .values({
      org_id: input.orgId,
      thread_id: input.threadId,
      actor_id: agentActorId,
      role: 'member',
      joined_at: now,
    })
    .execute();
}

export async function cleanupChatOrg(provider: PersistenceProvider, orgId: string): Promise<void> {
  const session = await provider.openOrg(orgId);
  const db = session.kysely;
  const tables = [
    'usage',
    'org_audit',
    'signals',
    'compaction_requests',
    'model_quota_reservations',
    'model_quota_windows',
    'run_snapshots',
    'run_events',
    'runs',
    'thread_message_queue',
    'thread_members',
    'thread_read_states',
    'thread_participants',
    'thread_log_deletions',
    'attachments',
    'thread_plans',
    'source_materialization_projections',
    'source_materializations',
    'repository_worktrees',
    'sources',
    'execution_profile_nodes',
    'execution_profiles',
    'org_execution_settings',
    'llm_models',
    'llm_providers',
    'agents',
    'departments',
    'threads',
    'actors',
    'org_config_revisions',
    'source_operation_grants',
    'source_write_leases',
    'source_path_locks',
    'source_backup_selection',
    'org_settings',
  ] as const;
  for (const table of tables) {
    await db.deleteFrom(table).where('org_id', '=', orgId).execute();
  }
  await db.deleteFrom('orgs').where('id', '=', orgId).execute();
}
