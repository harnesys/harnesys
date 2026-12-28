import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentConflictException } from '../../domain/agent/agent.error.ts';
import type { AgentPatch } from '../../domain/agent/agent.ts';
import {
  actorsTable,
  departmentMembersTable,
  departmentsTable,
} from '../org-sqlite/schema/index.ts';
import {
  AGENT_ORG_1,
  AGENT_ORG_2,
  AGENT_T0,
  type AgentHarness,
  agentRecord,
  createAgentHarness,
} from './agent-registry.fixture.ts';

const HOOK_TIMEOUT_MS = 20_000;

describe('AgentRegistryAdapter', () => {
  let home: string;
  let h: AgentHarness;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-agent-registry-'));
    h = createAgentHarness(home);
  }, HOOK_TIMEOUT_MS);

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  }, HOOK_TIMEOUT_MS);

  test('insert, list, find and delete roundtrip', async () => {
    const created = await h.adapter.insert(agentRecord({ id: 'agent-1', name: 'Coder' }));
    expect(created.name).toBe('Coder');
    expect((await h.adapter.list(AGENT_ORG_1)).map((row) => row.id)).toEqual(['agent-1']);
    expect((await h.adapter.findById(AGENT_ORG_1, 'agent-1'))?.name).toBe('Coder');
    expect((await h.adapter.findByName(AGENT_ORG_1, 'Coder'))?.id).toBe('agent-1');
    expect(await h.adapter.findById(AGENT_ORG_1, 'missing')).toBeUndefined();
    expect(h.deskEvents.emitted.map((entry) => entry.type)).toEqual(['agent']);

    await h.adapter.delete(AGENT_ORG_1, 'agent-1');
    expect(await h.adapter.list(AGENT_ORG_1)).toEqual([]);
    expect(h.deskEvents.emitted.at(-1)?.type).toBe('agent-deleted');
  });

  test('persists ephemeral lab agents without desk events and deletes them cleanly', async () => {
    const ephemeral = agentRecord({
      id: 'ephemeral-agent',
      name: 'Eval Lab secret',
      config: { __evalLab: { ephemeral: true, variantId: 'v1', trialId: 't1' } },
    });
    const created = await h.adapter.insert(ephemeral);
    expect(created.id).toBe('ephemeral-agent');
    expect(await h.adapter.findById(AGENT_ORG_1, 'ephemeral-agent')).toBeDefined();
    expect(h.deskEvents.emitted).toEqual([]);

    await h.adapter.delete(AGENT_ORG_1, 'ephemeral-agent');
    expect(await h.adapter.findById(AGENT_ORG_1, 'ephemeral-agent')).toBeUndefined();
    expect(h.deskEvents.emitted).toEqual([]);
  });
  test('list keeps rows isolated per org', async () => {
    await h.adapter.insert(agentRecord({ id: 'agent-1', name: 'One' }));
    await h.adapter.insert(agentRecord({ id: 'agent-1', orgId: AGENT_ORG_2, name: 'Two' }));

    expect((await h.adapter.list(AGENT_ORG_1)).map((row) => row.name)).toEqual(['One']);
    expect((await h.adapter.list(AGENT_ORG_2)).map((row) => row.name)).toEqual(['Two']);
    expect(await h.adapter.findByName(AGENT_ORG_2, 'One')).toBeUndefined();
    await h.adapter.update(AGENT_ORG_1, 'agent-1', { role: 'changed' });
    expect((await h.adapter.findById(AGENT_ORG_2, 'agent-1'))?.role).toBe('coder');
  });

  test('the config pack roundtrips derived fields and survives a patch', async () => {
    h.seedSource(AGENT_ORG_1, 'src-1', '/work/src-1');
    const record = agentRecord({
      id: 'agent-config',
      config: { color: 'red', custom: { nested: true } },
      skills: ['alpha'],
      mcpServers: ['server-a'],
      enabledPlugins: { pluginA: true },
      defaultModeId: 'mode-1',
      defaultWorkspaceRef: { kind: 'source', sourceId: 'src-1', subpath: 'pkg' },
      sharedSourceIds: ['src-1'],
      sourceLevels: { 'src-1': 'edit' },
      secretNames: ['TOKEN'],
      hooks: [{ event: 'SessionStart', handler: { type: 'command', command: 'echo hi' } }],
    });
    const created = await h.adapter.insert(record);

    expect(created).toMatchObject({
      config: { color: 'red', custom: { nested: true } },
      skills: ['alpha'],
      mcpServers: ['server-a'],
      enabledPlugins: { pluginA: true },
      defaultModeId: 'mode-1',
      defaultWorkspaceRef: { kind: 'source', sourceId: 'src-1', subpath: 'pkg' },
      sharedSourceIds: ['src-1'],
      sourceLevels: { 'src-1': 'edit' },
      secretNames: ['TOKEN'],
    });
    expect(created.hooks).toHaveLength(1);

    const packed = (h.rawAgent('agent-config')?.config as string | undefined) ?? '{}';
    const parsed = JSON.parse(packed) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      skills: ['alpha'],
      mcpServers: ['server-a'],
      enabledPlugins: { pluginA: true },
      defaultModeId: 'mode-1',
      sharedSourceIds: ['src-1'],
      sourceLevels: { 'src-1': 'edit' },
      secretNames: ['TOKEN'],
    });

    const updated = await h.adapter.update(AGENT_ORG_1, 'agent-config', {
      instructions: 'new instructions',
    });
    expect(updated.instructions).toBe('new instructions');
    expect(updated.skills).toEqual(['alpha']);
    expect(updated.enabledPlugins).toEqual({ pluginA: true });
    expect(updated.defaultWorkspaceRef).toEqual({
      kind: 'source',
      sourceId: 'src-1',
      subpath: 'pkg',
    });
  });

  test('unknown shared sources and source levels are pruned on read', async () => {
    h.seedSource(AGENT_ORG_1, 'src-1', '/work/src-1');
    await h.adapter.insert(
      agentRecord({
        id: 'agent-sources',
        sharedSourceIds: ['src-1', 'missing'],
        sourceLevels: { 'src-1': 'read', missing: 'edit' },
      }),
    );

    const listed = await h.adapter.list(AGENT_ORG_1);
    expect(listed[0]?.sharedSourceIds).toEqual(['src-1']);
    expect(listed[0]?.sourceLevels).toEqual({ 'src-1': 'read' });
    expect((await h.adapter.findById(AGENT_ORG_1, 'agent-sources'))?.sharedSourceIds).toEqual([
      'src-1',
    ]);
  });

  test('primary department resolves through the agent actor, not the actor id', async () => {
    await h.adapter.insert(agentRecord({ id: 'agent-dept' }));
    await h.adapter.insert(agentRecord({ id: 'agent-shadow' }));
    await h.adapter.insert(agentRecord({ id: 'agent-none' }));

    const db = h.db(AGENT_ORG_1);
    db.insert(departmentsTable)
      .values([
        {
          id: 'dep-1',
          orgId: AGENT_ORG_1,
          name: 'Engineering',
          createdAt: AGENT_T0,
          updatedAt: AGENT_T0,
        },
        {
          id: 'dep-2',
          orgId: AGENT_ORG_1,
          name: 'Sales',
          createdAt: AGENT_T0,
          updatedAt: AGENT_T0,
        },
      ])
      .run();
    db.insert(actorsTable)
      .values([
        {
          id: 'actor-agent-dept',
          orgId: AGENT_ORG_1,
          kind: 'agent',
          refId: 'agent-dept',
          displayName: 'Agent Dept',
          createdAt: AGENT_T0,
          updatedAt: AGENT_T0,
        },
        {
          id: 'agent-shadow',
          orgId: AGENT_ORG_1,
          kind: 'user',
          refId: 'user-42',
          displayName: 'Shadow User',
          createdAt: AGENT_T0,
          updatedAt: AGENT_T0,
        },
        {
          id: 'actor-user-alias',
          orgId: AGENT_ORG_1,
          kind: 'user',
          refId: 'agent-none',
          displayName: 'Alias User',
          createdAt: AGENT_T0,
          updatedAt: AGENT_T0,
        },
      ])
      .run();
    db.insert(departmentMembersTable)
      .values([
        {
          orgId: AGENT_ORG_1,
          departmentId: 'dep-1',
          actorId: 'actor-agent-dept',
          role: 'member',
          isPrimary: true,
          joinedAt: AGENT_T0,
        },
        {
          orgId: AGENT_ORG_1,
          departmentId: 'dep-2',
          actorId: 'agent-shadow',
          role: 'member',
          isPrimary: true,
          joinedAt: AGENT_T0,
        },
        {
          orgId: AGENT_ORG_1,
          departmentId: 'dep-1',
          actorId: 'actor-user-alias',
          role: 'member',
          isPrimary: true,
          joinedAt: AGENT_T0,
        },
      ])
      .run();

    expect((await h.adapter.findById(AGENT_ORG_1, 'agent-dept'))?.departmentId).toBe('dep-1');
    expect((await h.adapter.findByName(AGENT_ORG_1, 'agent-dept'))?.departmentId).toBe('dep-1');

    const listed = await h.adapter.list(AGENT_ORG_1);
    expect(listed.find((row) => row.id === 'agent-dept')?.departmentId).toBe('dep-1');
    expect(listed.find((row) => row.id === 'agent-shadow')?.departmentId).toBeNull();
    expect(listed.find((row) => row.id === 'agent-none')?.departmentId).toBeNull();
  });

  test('a duplicate agent name in one org maps to AgentConflictException', async () => {
    await h.adapter.insert(agentRecord({ id: 'agent-1', name: 'One' }));
    await h.adapter.insert(agentRecord({ id: 'agent-2', name: 'Two' }));
    await expect(h.adapter.insert(agentRecord({ id: 'agent-3', name: 'Two' }))).rejects.toThrow(
      AgentConflictException,
    );
    await expect(h.adapter.update(AGENT_ORG_1, 'agent-1', { name: 'Two' })).rejects.toThrow(
      AgentConflictException,
    );
  });

  test('concurrent updates on different fields lose nothing', async () => {
    await h.adapter.insert(agentRecord({ id: 'agent-race' }));
    const patches: AgentPatch[] = [
      { role: 'reviewer' },
      { instructions: 'from second update' },
      { budgetUsdDaily: 12.5 },
    ];
    await Promise.all(patches.map((patch) => h.adapter.update(AGENT_ORG_1, 'agent-race', patch)));

    const record = await h.adapter.findById(AGENT_ORG_1, 'agent-race');
    expect(record).toMatchObject({
      role: 'reviewer',
      instructions: 'from second update',
      budgetUsdDaily: 12.5,
    });
    expect(record?.updatedAt).not.toBe(AGENT_T0);
  });
});
