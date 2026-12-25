import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { CapabilityScope } from 'harnesys';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import { ModePresetConflictException } from '../../../domain/mode-presets/mode-preset.error.ts';
import { ApprovalStoreAdapter } from '../../approvals/approval-store.adapter.ts';
import { ModePresetRegistryAdapter } from '../../mode-presets/mode-preset-registry.adapter.ts';
import { OrgPlanPort } from '../../runtime/packs/org-plan.port.ts';
import { ThreadPlanStoreAdapter } from '../../thread/thread-plan-store.adapter.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { RecordingLogger } from '../sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../transaction/org-transaction.store.ts';
import { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function configWith(databaseUrl: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

function uniqueOrg(label: string): string {
  return `p42f-${label}-${crypto.randomUUID()}`;
}

function scopeOf(orgId: string, threadId: string): CapabilityScope {
  return { orgId, agentId: 'agent-1', threadId, sourceIds: [] };
}

describePostgres('plans, approvals and mode presets on Postgres', () => {
  const createdOrgIds: string[] = [];
  let provider: PostgresPersistenceProvider;
  let session: OrgSession;
  let approvals: ApprovalStoreAdapter;

  beforeAll(async () => {
    provider = new PostgresPersistenceProvider(configWith(DATABASE_URL));
    session = await provider.openOrg(uniqueOrg('migrations'));
    approvals = new ApprovalStoreAdapter(
      provider,
      new OrgTransactionStore(provider, new RecordingLogger()),
    );
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await session.kysely.deleteFrom('approvals').where('org_id', 'in', createdOrgIds).execute();
      await session.kysely
        .deleteFrom('mode_presets')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('thread_plans')
        .where('org_id', 'in', createdOrgIds)
        .execute();
    }
    await provider.onModuleDestroy();
  });

  function orgId(label: string): string {
    const id = uniqueOrg(label);
    createdOrgIds.push(id);
    return id;
  }

  test('thread plans upsert, read and delete in scope', async () => {
    const orgA = orgId('plan-a');
    const orgB = orgId('plan-b');
    const port = new OrgPlanPort(new ThreadPlanStoreAdapter(provider));
    const threadId = 'shared-thread';
    const savedA = await port.save(scopeOf(orgA, threadId), {
      overview: 'a',
      items: [{ title: 'a', description: 'a' }],
    });
    const savedB = await port.save(scopeOf(orgB, threadId), {
      overview: 'b',
      items: [{ title: 'b', description: 'b' }],
    });
    expect((await port.get(scopeOf(orgA, threadId)))?.id).toBe(savedA.id);
    expect((await port.get(scopeOf(orgB, threadId)))?.id).toBe(savedB.id);
    const replaced = await port.save(scopeOf(orgA, threadId), {
      overview: 'a2',
      items: [{ title: 'a2', description: 'a2' }],
    });
    expect((await port.get(scopeOf(orgA, threadId)))?.id).toBe(replaced.id);
    expect((await port.get(scopeOf(orgB, threadId)))?.overview).toBe('b');
    await expect(port.delete(scopeOf(orgA, threadId))).resolves.toEqual({ deleted: true });
    expect(await port.get(scopeOf(orgA, threadId))).toBeNull();
    expect((await port.get(scopeOf(orgB, threadId)))?.overview).toBe('b');
  });

  test('approval request, list, decide and resume transitions stay conditional', async () => {
    const orgA = orgId('approval-a');
    const runId = crypto.randomUUID();
    const first = await approvals.request(orgA, {
      runId,
      agentId: 'agent-1',
      threadId: 'thread-1',
      interruptId: 'perm/1/0',
      kind: 'tool',
      question: 'allow?',
      options: ['approve', 'approve_once', 'deny'],
      context: { source: 'permission', ops: ['tool:write_file'] },
      targetActorId: null,
    });
    const repeated = await approvals.request(orgA, {
      runId,
      agentId: 'agent-1',
      threadId: 'thread-1',
      interruptId: 'perm/1/0',
      kind: 'tool',
      question: 'allow?',
      options: ['approve', 'approve_once', 'deny'],
      context: { source: 'permission', ops: ['tool:write_file'] },
      targetActorId: null,
    });
    expect(repeated.id).toBe(first.id);
    expect(await approvals.list(orgA, { status: 'pending' })).toHaveLength(1);
    const results = await Promise.all([
      approvals.decide(orgA, {
        approvalId: first.id,
        decision: 'approve',
        surface: 'web',
        decidedByActorId: 'actor-1',
      }),
      approvals.decide(orgA, {
        approvalId: first.id,
        decision: 'deny',
        surface: 'telegram',
        decidedByActorId: 'actor-1',
      }),
    ]);
    expect(results.filter((result) => result.winner)).toHaveLength(1);
    const decided = await approvals.get(orgA, first.id);
    expect(decided?.decisionSeq).toBe(1);
    expect(decided?.resumeState).toBe('decided');
    const future = new Date(Date.now() + 60_000).toISOString();
    expect((await approvals.listResumable(orgA, future, 10)).map((row) => row.id)).toEqual([
      first.id,
    ]);
    expect((await approvals.markResumeApplied(orgA, first.id))?.resumeState).toBe('applied');
    expect(await approvals.listResumable(orgA, future, 10)).toEqual([]);
  });

  test('markRunCancelled and cross-org approval reads stay in scope', async () => {
    const orgA = orgId('approval-cancel-a');
    const orgB = orgId('approval-cancel-b');
    const runId = crypto.randomUUID();
    const request = {
      runId,
      agentId: 'agent-1',
      threadId: 'thread-1',
      interruptId: 'perm/1/0',
      kind: 'tool' as const,
      question: 'allow?',
      options: ['approve', 'deny'] as const,
      context: { source: 'permission' },
      targetActorId: null,
    };
    const rowA = await approvals.request(orgA, { ...request, options: [...request.options] });
    const rowB = await approvals.request(orgB, { ...request, options: [...request.options] });
    expect(await approvals.get(orgB, rowA.id)).toBeNull();
    expect((await approvals.markRunCancelled(orgA, runId)).map((row) => row.id)).toEqual([rowA.id]);
    expect((await approvals.get(orgB, rowB.id))?.status).toBe('pending');
  });

  test('mode presets purge legacy builtins and keep org scopes apart', async () => {
    const orgA = orgId('preset-a');
    const orgB = orgId('preset-b');
    const registry = new ModePresetRegistryAdapter(provider);
    const now = new Date().toISOString();
    await registry.insert({
      orgId: orgA,
      id: 'plan',
      name: 'Plan',
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: {},
      builtin: true,
      installedByDefault: true,
      createdAt: now,
      updatedAt: now,
    });
    expect(await registry.list(orgA)).toEqual([]);
    expect(await registry.findById(orgA, 'plan')).toBeUndefined();
    const custom = await registry.insert({
      orgId: orgA,
      id: 'custom',
      name: 'Custom',
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: {},
      builtin: false,
      installedByDefault: false,
      createdAt: now,
      updatedAt: now,
    });
    expect(custom.orgId).toBe(orgA);
    await expect(registry.insert({ ...custom, name: 'Custom 2', orgId: orgA })).rejects.toThrow(
      ModePresetConflictException,
    );
    expect(await registry.findById(orgB, 'custom')).toBeUndefined();
    const updated = await registry.update(orgA, 'custom', {
      name: 'Renamed',
      updatedAt: now,
    });
    expect(updated.name).toBe('Renamed');
    await registry.delete(orgA, 'custom');
    expect(await registry.findById(orgA, 'custom')).toBeUndefined();
  });
});
