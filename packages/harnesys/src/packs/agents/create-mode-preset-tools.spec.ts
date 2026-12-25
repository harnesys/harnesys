import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createModePresetTools } from './create-mode-preset-tools.ts';

const ctx = {} as ToolContext;
const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function presetOf(id: string, name: string) {
  return {
    orgId: 'org-1',
    id,
    name,
    builtin: false,
    installedByDefault: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function presetTool(): {
  tool: ToolDefinition;
  created: unknown[];
  updated: unknown[];
  deleted: string[];
} {
  const created: unknown[] = [];
  const updated: unknown[] = [];
  const deleted: string[] = [];
  const agents: AgentsCatalogPort = {
    list: async () => [],
    get: async () => null,
    create: async () => {
      throw new Error('not used');
    },
    createModePreset: async (_scope, body) => {
      created.push(body);
      return presetOf(body.id, body.name);
    },
    updateModePreset: async (_scope, id, body) => {
      updated.push({ id, body });
      return presetOf(id, body.name ?? 'Preset');
    },
    deleteModePreset: async (_scope, id) => {
      deleted.push(id);
    },
  };
  const tools = createModePresetTools({ agents, resolveScope: () => scope });
  if (tools.length !== 1) {
    throw new Error(`expected one mode_presets tool, got ${tools.length}`);
  }
  const found = tools[0];
  if (found === undefined) {
    throw new Error('mode_presets missing');
  }
  return { tool: found, created, updated, deleted };
}

describe('mode_presets merged tool', () => {
  test('exposes one flat action tool with the preset action enum', () => {
    const { tool } = presetTool();
    expect(tool.name).toBe('mode_presets');
    const schema = tool.input as {
      required?: string[];
      properties?: { action?: { enum?: string[] } };
      oneOf?: unknown;
    };
    expect(schema.required).toEqual(['action']);
    expect(schema.properties?.action?.enum).toEqual(['create', 'update', 'delete']);
    expect(schema.oneOf).toBeUndefined();
    expect(tool.sideEffectFor?.({ action: 'create' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'update' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'delete' })).toBe('write');
    expect(tool.operationsFor?.({ action: 'create' })).toEqual([]);
    expect(tool.operationsFor?.({ action: 'update' })).toEqual([]);
    expect(tool.operationsFor?.({ action: 'delete' })).toEqual([]);
  });

  test('unknown or missing action fails with the valid action list', async () => {
    const { tool, created, updated, deleted } = presetTool();
    const bogus = (await tool.execute({ action: 'rename', id: 'preset' }, ctx)) as {
      error: string;
    };
    expect(bogus.error).toContain('unknown action: "rename"');
    expect(bogus.error).toContain('create, update, delete');
    const missing = (await tool.execute({ id: 'preset' }, ctx)) as { error: string };
    expect(missing.error).toContain('unknown action: undefined');
    expect(missing.error).toContain('create, update, delete');
    expect(created).toEqual([]);
    expect(updated).toEqual([]);
    expect(deleted).toEqual([]);
  });

  test('dispatches create, update and delete with preserved input validation', async () => {
    const { tool, created, updated, deleted } = presetTool();
    expect(
      validateToolInput(tool.input, {
        action: 'create',
        id: 'preset',
        name: 'Preset',
        exposure: { read_file: 'direct' },
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(tool.input, {
        action: 'update',
        id: 'preset',
        tools: null,
      }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'delete', id: 'preset' }).ok).toBe(true);

    await tool.execute(
      {
        action: 'create',
        id: 'preset',
        name: 'Preset',
        tools: ['read_file', 'read_file'],
      },
      ctx,
    );
    await tool.execute(
      {
        action: 'update',
        id: 'preset',
        name: 'Renamed',
        tools: null,
        installedByDefault: true,
      },
      ctx,
    );
    const removed = await tool.execute({ action: 'delete', id: 'preset' }, ctx);

    expect(created).toEqual([{ id: 'preset', name: 'Preset', tools: ['read_file'] }]);
    expect(updated).toEqual([
      {
        id: 'preset',
        body: { name: 'Renamed', tools: null, installedByDefault: true },
      },
    ]);
    expect(deleted).toEqual(['preset']);
    expect(removed).toEqual({ removed: true });
  });

  test('keeps per-action validation errors', async () => {
    const { tool } = presetTool();
    const create = (await tool.execute({ action: 'create', id: 'preset' }, ctx)) as {
      error: string;
    };
    expect(create.error).toContain('name');
    const update = (await tool.execute({ action: 'update', name: 'Renamed' }, ctx)) as {
      error: string;
    };
    expect(update.error).toContain('mode id');
    const del = (await tool.execute({ action: 'delete', id: 'default' }, ctx)) as {
      error: string;
    };
    expect(del.error).toContain('"default" is reserved');
  });
});
