import { describe, expect, test } from 'bun:test';
import type { CreateAgentBody } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { packsFromConfig } from '../../domain/agent/agent-pack-config.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import { MemoryActorStore, MemoryAgentRegistry } from '../actors/actor-directory.fixture.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { CreateAgentUseCase } from './create-agent.use-case.ts';

const ORG = 'org-1';

function body(): CreateAgentBody {
  return { name: 'Reviewer', role: 'reviewer', instructions: 'review' };
}

async function actor(
  actors: MemoryActorStore,
  kind: 'user' | 'agent',
  status: 'active' | 'inactive' | 'departed',
): Promise<ActorRecord> {
  return await actors.create({
    orgId: ORG,
    kind,
    refId: `${kind}-1`,
    displayName: kind === 'user' ? 'Anna Petrova' : 'Coder',
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
  });
}

function useCase(actors: MemoryActorStore, agents: MemoryAgentRegistry): CreateAgentUseCase {
  return new CreateAgentUseCase(
    agents,
    {} as DepartmentRegistryPort,
    {} as ModePresetRegistryPort,
    {} as ExecutionProfilePort,
    {} as SourceRegistryPort,
    {} as HostFsLayoutPort,
    {
      get: () => ({ id: 'host-1', name: 'Host', listen: '127.0.0.1:0', token: 'token' }),
    } as MachineConfigPort,
    {} as ActorDirectory,
    actors,
    {} as DepartmentMembershipService,
    directTransactions(),
    {
      get: () => ({ defaultModelId: 'model-1' }),
      load: async () => ({ defaultModelId: 'model-1' }),
    } as never,
    {
      findById: async () => ({
        id: 'model-1',
        providerId: 'provider-1',
        name: 'gpt-4o',
      }),
    } as never,
    {
      findById: async () => ({ id: 'provider-1', name: 'openai', enabled: true }),
    } as never,
  );
}

describe('CreateAgentUseCase explicit owner', () => {
  test('rejects a missing, non-person, inactive or departed explicit owner', async () => {
    for (const owner of [
      null,
      { kind: 'agent' as const, status: 'active' as const },
      { kind: 'user' as const, status: 'inactive' as const },
      { kind: 'user' as const, status: 'departed' as const },
    ]) {
      const agents = new MemoryAgentRegistry();
      const actors = new MemoryActorStore();
      const ownerId =
        owner === null ? 'actor-missing' : (await actor(actors, owner.kind, owner.status)).id;
      await expect(
        useCase(actors, agents).execute({ orgId: ORG, body: body(), ownerActorId: ownerId }),
      ).rejects.toThrow();
      expect(agents.items).toHaveLength(0);
    }
  });

  test('accepts an active person owner and echoes the owner in the result', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    const owner = await actor(actors, 'user', 'active');

    const created = await useCase(actors, agents).execute({
      orgId: ORG,
      body: body(),
      ownerActorId: owner.id,
    });

    expect(created.owner).toMatchObject({ id: owner.id, kind: 'user' });
  });
});

describe('CreateAgentUseCase graph validation', () => {
  test('rejects a supplied graph with structural errors', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await expect(
      useCase(actors, agents).execute({
        orgId: ORG,
        body: {
          ...body(),
          config: {
            graphJson: {
              nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
              edges: [],
            },
          },
        },
      }),
    ).rejects.toThrow('invalid agent graph');
  });
});

describe('CreateAgentUseCase pack declarations', () => {
  test('marks supplied packs explicit and leaves tools-only creates on legacy defaults', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();

    const explicit = await useCase(actors, agents).execute({
      orgId: ORG,
      body: { ...body(), name: 'Explicit', config: { capabilitiesJson: {} } },
    });
    expect(explicit.config?.capabilitiesExplicit).toBe(true);
    expect(packsFromConfig(explicit.config ?? {})).toEqual({});

    const legacy = await useCase(actors, agents).execute({
      orgId: ORG,
      body: { ...body(), name: 'Tools only', tools: ['read_file'] },
    });
    expect(legacy.config?.capabilitiesExplicit).toBeUndefined();
    expect(packsFromConfig(legacy.config ?? {})).toEqual({ core: {}, files: {}, shell: {} });
  });
});
