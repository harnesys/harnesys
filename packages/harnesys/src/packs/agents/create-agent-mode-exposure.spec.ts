import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { AgentModeDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createAgentModeTools } from './create-agent-mode-tools.ts';
import { createModePresetTools } from './create-mode-preset-tools.ts';

const ctx = {} as ToolContext;
const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

describe('local mode exposure settings', () => {
  const applied = {
    changeId: 'change-1',
    status: 'applied' as const,
    effectiveFrom: 'next-run' as const,
    note: 'applied',
    capabilityDelta: {
      added: [],
      removed: [],
      directAdded: [],
      permissionsEscalated: [],
      skillsAdded: [],
      budgetExpanded: [],
      sourcesAdded: [],
      sourceLevelsUpgraded: [],
      secretsAdded: [],
      pluginsEnabled: [],
      mcpServersAdded: [],
      modeChanged: false,
    },
    diff: {},
  };

  function toolsWithModes(modes: AgentModeDefinition[]): {
    create: ToolDefinition;
    update: ToolDefinition;
    seen: unknown[];
  } {
    const seen: unknown[] = [];
    const agents: AgentsCatalogPort = {
      list: async () => [],
      get: async () => null,
      create: async () => {
        throw new Error('not used');
      },
      listLocalModes: async () => ({ modes, modeId: null }),
      changeSet: async (_scope, input) => {
        seen.push(input);
        return applied;
      },
    };
    const byName = new Map(
      createAgentModeTools({ agents, resolveScope: () => scope }).map((t) => [t.name, t]),
    );
    const create = byName.get('modes_create');
    const update = byName.get('modes_update');
    if (create === undefined || update === undefined) {
      throw new Error('mode tools missing');
    }
    return { create, update, seen };
  }

  test('modes_create accepts and forwards exposure and exposureDefault', async () => {
    const { create, seen } = toolsWithModes([]);
    expect(
      validateToolInput(create.input, {
        id: 'focused',
        name: 'Focused',
        reason: 'narrow',
        exposure: { read_file: 'direct' },
        exposureDefault: 'deferred',
      }).ok,
    ).toBe(true);
    await create.execute(
      {
        id: 'focused',
        name: 'Focused',
        reason: 'narrow',
        exposure: { read_file: 'direct' },
        exposureDefault: 'deferred',
      },
      ctx,
    );
    expect(seen).toEqual([
      {
        agentId: 'agent-1',
        changes: {
          modes: [
            {
              id: 'focused',
              name: 'Focused',
              exposure: { read_file: 'direct' },
              exposureDefault: 'deferred',
            },
          ],
        },
        reason: 'narrow',
      },
    ]);
  });

  test('modes_update preserves exposure fields on unrelated edits and can clear them', async () => {
    const existing = [
      {
        id: 'focused',
        name: 'Focused',
        instructions: 'old',
        exposure: { read_file: 'direct' as const },
        exposureDefault: 'deferred' as const,
      },
    ];
    const { update, seen } = toolsWithModes(existing);
    await update.execute({ id: 'focused', instructions: 'new', reason: 'edit' }, ctx);
    await update.execute(
      { id: 'focused', exposure: null, exposureDefault: null, reason: 'reset' },
      ctx,
    );
    expect(seen).toEqual([
      {
        agentId: 'agent-1',
        changes: {
          modes: [
            {
              id: 'focused',
              name: 'Focused',
              instructions: 'new',
              exposure: { read_file: 'direct' },
              exposureDefault: 'deferred',
            },
          ],
        },
        reason: 'edit',
      },
      {
        agentId: 'agent-1',
        changes: {
          modes: [{ id: 'focused', name: 'Focused', instructions: 'old' }],
        },
        reason: 'reset',
      },
    ]);
  });

  test('mode preset schema accepts exposure but rejects exposureDefault', async () => {
    const created: unknown[] = [];
    const agents: AgentsCatalogPort = {
      list: async () => [],
      get: async () => null,
      create: async () => {
        throw new Error('not used');
      },
      createModePreset: async (_scope, body) => {
        created.push(body);
        return {
          orgId: 'org-1',
          id: body.id,
          name: body.name,
          builtin: false,
          installedByDefault: false,
          exposure: body.exposure,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
      },
    };
    const presetCreate = createModePresetTools({ agents, resolveScope: () => scope }).find(
      (t) => t.name === 'mode_presets_create',
    );
    if (presetCreate === undefined) {
      throw new Error('mode_presets_create missing');
    }
    expect(
      validateToolInput(presetCreate.input, {
        id: 'preset',
        name: 'Preset',
        exposure: { read_file: 'direct' },
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(presetCreate.input, {
        id: 'preset',
        name: 'Preset',
        exposureDefault: 'deferred',
      }).ok,
    ).toBe(false);
    await presetCreate.execute(
      { id: 'preset', name: 'Preset', exposure: { read_file: 'direct' } },
      ctx,
    );
    expect(created).toEqual([
      {
        id: 'preset',
        name: 'Preset',
        exposure: { read_file: 'direct' },
      },
    ]);
  });
});
