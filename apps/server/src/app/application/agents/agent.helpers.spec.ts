import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import type {
  ModePresetInsert,
  ModePresetPatch,
  ModePresetRecord,
} from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import {
  assertAgentWriteAccess,
  requireActiveUserActor,
  validateDefaultModeId,
} from './agent.helpers.ts';

class FakeModePresets extends ModePresetRegistryPort {
  constructor(private readonly ids: string[]) {
    super();
  }

  async list(): Promise<ModePresetRecord[]> {
    return [];
  }

  async findById(_orgId: string, id: string): Promise<ModePresetRecord | undefined> {
    return this.ids.includes(id)
      ? ({
          orgId: _orgId,
          id,
          name: id,
          description: '',
          instructions: '',
          skills: [],
          packs: {},
          permissions: {},
          builtin: true,
          installedByDefault: true,
          createdAt: '',
          updatedAt: '',
        } satisfies ModePresetRecord)
      : undefined;
  }

  async insert(_rec: ModePresetInsert): Promise<ModePresetRecord> {
    throw new Error('not implemented');
  }

  async update(_orgId: string, _id: string, _patch: ModePresetPatch): Promise<ModePresetRecord> {
    throw new Error('not implemented');
  }

  async delete(): Promise<void> {}
  async ensureSeeded(): Promise<void> {}
}

describe('validateDefaultModeId', () => {
  const orgId = crypto.randomUUID();
  const presets = new FakeModePresets(['ask', 'auto']);

  test('allows null and default', async () => {
    await expect(validateDefaultModeId(presets, orgId, null)).resolves.toBeUndefined();
    await expect(validateDefaultModeId(presets, orgId, 'default')).resolves.toBeUndefined();
  });

  test('allows known preset id', async () => {
    await expect(validateDefaultModeId(presets, orgId, 'ask')).resolves.toBeUndefined();
  });

  test('rejects unknown preset id', async () => {
    await expect(validateDefaultModeId(presets, orgId, 'nope')).rejects.toThrow(
      AgentValidationException,
    );
  });
});

describe('requireActiveUserActor', () => {
  const orgId = crypto.randomUUID();

  async function storeWith(kind: 'user' | 'agent', status: 'active' | 'inactive' | 'departed') {
    const actors = new MemoryActorStore();
    const actor = await actors.create({
      orgId,
      kind,
      refId: `${kind}-1`,
      displayName: kind === 'user' ? 'Anna Petrova' : 'Coder',
      handle: null,
      avatar: null,
      color: null,
      status,
      listed: true,
    });
    return { actors, actor };
  }

  test('returns an active person actor', async () => {
    const { actors, actor } = await storeWith('user', 'active');
    await expect(requireActiveUserActor(actors, orgId, actor.id)).resolves.toMatchObject({
      id: actor.id,
      kind: 'user',
    });
  });

  test('rejects a missing actor with an actionable hint', async () => {
    const { actors } = await storeWith('user', 'active');
    await expect(requireActiveUserActor(actors, orgId, 'actor-missing')).rejects.toThrow(
      'pick an active person actorId from org_directory',
    );
  });

  test('rejects an agent actor instead of accepting it as an owner', async () => {
    const { actors, actor } = await storeWith('agent', 'active');
    await expect(requireActiveUserActor(actors, orgId, actor.id)).rejects.toThrow(
      "use the agent's owner actorId instead",
    );
  });

  test('rejects inactive and departed owners', async () => {
    const inactive = await storeWith('user', 'inactive');
    await expect(requireActiveUserActor(inactive.actors, orgId, inactive.actor.id)).rejects.toThrow(
      'is inactive',
    );
    const departed = await storeWith('user', 'departed');
    await expect(requireActiveUserActor(departed.actors, orgId, departed.actor.id)).rejects.toThrow(
      'is departed',
    );
  });
});

describe('assertAgentWriteAccess', () => {
  const orgId = crypto.randomUUID();

  function principal(capabilities: string[], principalOrgId: string = orgId): UserPrincipal {
    return {
      kind: 'user',
      userId: 'user-1',
      orgId: principalOrgId,
      capabilities,
      isHostAdmin: false,
    };
  }

  test('trusts internal callers without a principal', () => {
    expect(() => assertAgentWriteAccess(null, orgId)).not.toThrow();
    expect(() => assertAgentWriteAccess(undefined, orgId)).not.toThrow();
  });

  test('rejects viewers and principals from another org', () => {
    expect(() => assertAgentWriteAccess(principal([...ROLE_PRESETS.viewer]), orgId)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      assertAgentWriteAccess(principal([...ROLE_PRESETS.owner], 'other-org'), orgId),
    ).toThrow(ForbiddenException);
  });

  test('requires both agent.manage and desk.write', () => {
    expect(() => assertAgentWriteAccess(principal(['desk.write']), orgId)).toThrow(
      ForbiddenException,
    );
    expect(() => assertAgentWriteAccess(principal(['agent.manage']), orgId)).toThrow(
      ForbiddenException,
    );
  });

  test('allows operator, admin and owner principals', () => {
    for (const role of ['operator', 'admin', 'owner'] as const) {
      expect(() => assertAgentWriteAccess(principal([...ROLE_PRESETS[role]]), orgId)).not.toThrow();
    }
  });
});
