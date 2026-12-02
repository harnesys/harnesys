import { describe, expect, test } from 'bun:test';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import type {
  ModePresetInsert,
  ModePresetPatch,
  ModePresetRecord,
} from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { validateDefaultModeId } from './agent.helpers.ts';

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
