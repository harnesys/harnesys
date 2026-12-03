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
import { assertAgentWriteAccess, validateDefaultModeId } from './agent.helpers.ts';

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

describe('assertAgentWriteAccess', () => {
  const orgId = crypto.randomUUID();

  function principal(capabilities: string[], principalOrgId: string = orgId): UserPrincipal {
    return { kind: 'user', userId: 'user-1', orgId: principalOrgId, capabilities };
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
