import { describe, expect, test } from 'bun:test';
import type { AgentDefinition } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import type { ModelCatalog } from '../runtime/model-catalog.ts';
import {
  type AgentsResolveDeps,
  type AgentsResolvePlugin,
  createAgentsResolve,
} from '../runtime/org-runtime-agents.ts';

const ORG_ID = 'org-roster';

function record(id: string, name: string): AgentRecord {
  return {
    id,
    orgId: ORG_ID,
    name,
    role: 'worker',
    instructions: 'x',
    budgetUsdDaily: null,
    level: id === 'parent' ? 'top' : 'delegate',
    parentId: id === 'parent' ? null : 'parent',
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
  };
}

class ControlledAgents extends AgentRegistryPort {
  rows: AgentRecord[] = [];
  private held: { promise: Promise<AgentRecord[]>; resolve: (rows: AgentRecord[]) => void } | null =
    null;

  holdNext(): (rows: AgentRecord[]) => void {
    let resolve!: (rows: AgentRecord[]) => void;
    const promise = new Promise<AgentRecord[]>((done) => {
      resolve = done;
    });
    this.held = { promise, resolve };
    return (rows) => {
      this.held = null;
      resolve(rows);
    };
  }

  async list(): Promise<AgentRecord[]> {
    const held = this.held;
    if (held !== null) {
      this.held = null;
      return await held.promise;
    }
    return [...this.rows];
  }

  async findById(): Promise<AgentRecord | undefined> {
    return undefined;
  }

  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }

  async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.rows = [...this.rows, rec];
    return rec;
  }

  async update(): Promise<AgentRecord> {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

const catalog: Pick<ModelCatalog, 'refresh' | 'lookup'> = {
  refresh: async () => {},
  lookup: () => undefined,
};

class EmptyModePresets extends ModePresetRegistryPort {
  async list(): Promise<ModePresetRecord[]> {
    return [];
  }

  async findById(): Promise<ModePresetRecord | undefined> {
    return undefined;
  }

  async insert(): Promise<ModePresetRecord> {
    throw new Error('not used');
  }

  async update(): Promise<ModePresetRecord> {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}

  async ensureSeeded(): Promise<void> {}
}

const plugin: AgentsResolvePlugin = {
  view: {
    resolvePluginAgent: () => undefined,
    roster: () => [],
  },
};

function depsOf(agents: AgentRegistryPort): AgentsResolveDeps {
  return { orgId: ORG_ID, agents, catalog, modes: new EmptyModePresets() };
}

function parentDef(): AgentDefinition {
  return { id: 'parent', prompts: {}, graph: { nodes: {}, edges: [] } };
}

describe('createAgentsResolve snapshots and refresh ordering', () => {
  test('a stale refresh cannot overwrite a newer roster', async () => {
    const registry = new ControlledAgents();
    registry.rows = [record('parent', 'Genie')];
    const resolve = await createAgentsResolve(depsOf(registry), plugin);

    const finishOldRefresh = registry.holdNext();
    const oldRefresh = resolve.refresh();
    registry.rows = [record('parent', 'Genie'), record('web-scout', 'web-scout')];
    const newRefresh = resolve.refresh();
    await Bun.sleep(0);
    finishOldRefresh([record('parent', 'Genie')]);

    await Promise.all([oldRefresh, newRefresh]);

    expect(resolve.list().map((entry) => entry.id)).toContain('web-scout');
  });

  test('a snapshot keeps the roster of the run that captured it', async () => {
    const registry = new ControlledAgents();
    registry.rows = [record('parent', 'Genie')];
    const resolve = await createAgentsResolve(depsOf(registry), plugin);
    const before = resolve.snapshot();

    registry.rows = [record('parent', 'Genie'), record('web-scout', 'web-scout')];
    await resolve.refresh();
    const after = resolve.snapshot();

    expect(before.list().map((entry) => entry.id)).not.toContain('web-scout');
    expect(after.list().map((entry) => entry.id)).toContain('web-scout');
    expect(resolve.list().map((entry) => entry.id)).toContain('web-scout');
    expect(after.resolve('web-scout')?.name).toBe('web-scout');
    expect((await before.refresh()).list().map((entry) => entry.id)).toContain('web-scout');
    expect((await before.refresh()).list().map((entry) => entry.id)).toContain('web-scout');
  });

  test('refresh without a plugin keeps the captured initial and latest plugin view', async () => {
    const registry = new ControlledAgents();
    registry.rows = [record('parent', 'Genie')];
    const initialPlugin: AgentsResolvePlugin = {
      view: {
        resolvePluginAgent: () => undefined,
        roster: (parent) =>
          parent === undefined ? [] : [{ id: 'plugin-a', name: 'Plugin A', plugin: 'demo' }],
      },
    };
    const resolve = await createAgentsResolve(depsOf(registry), initialPlugin);
    expect(resolve.list(parentDef()).map((entry) => entry.id)).toContain('plugin-a');
    const refreshed = await resolve.refresh();
    expect(refreshed.list(parentDef()).map((entry) => entry.id)).toContain('plugin-a');

    const nextPlugin: AgentsResolvePlugin = {
      view: {
        resolvePluginAgent: () => undefined,
        roster: (parent) =>
          parent === undefined ? [] : [{ id: 'plugin-b', name: 'Plugin B', plugin: 'demo' }],
      },
    };
    await resolve.refresh(nextPlugin);
    const after = await resolve.refresh();
    expect(after.list(parentDef()).map((entry) => entry.id)).toContain('plugin-b');
    expect(after.list(parentDef()).map((entry) => entry.id)).not.toContain('plugin-a');
  });
});
