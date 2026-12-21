import { describe, expect, test } from 'bun:test';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { AgentPacks, PackRegistration } from '../domain/pack.ts';
import { definePack, registerPack } from '../domain/pack.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { ToolContext, ToolDefinition } from '../ports/tools.ts';
import type { CapabilityUniverse, ModeCapabilityFields } from './capability-set.ts';
import {
  projectToolRegistry,
  resolveCapabilitySet,
  WORKFLOW_STEP_TOOL_POLICY,
} from './capability-set.ts';
import { effectiveSkillRegistry } from './packs/pack-run.ts';
import { createLoadSkillTool } from './skills/create-load-skill-tool.ts';
import { createLoadToolsTool } from './tools/create-load-tools-tool.ts';

function toolOf(name: string): ToolDefinition {
  return {
    name,
    description: `${name} tool`,
    group: 'test',
    operations: [],
    input: { type: 'object', properties: {} },
    execute: () => 'done',
  };
}

function packOf(name: string, tools: string[]): PackRegistration {
  return registerPack(
    definePack({
      name,
      version: '1.0.0',
      description: `${name} pack`,
      meta: {
        tools: tools.map((tool) => ({ name: tool, description: tool })),
        skills: [],
        hasSettings: false,
      },
      create: () => ({ tools: tools.map(toolOf) }),
    }),
  );
}

function universe(mode: ModeCapabilityFields | undefined): CapabilityUniverse {
  return {
    registrations: [packOf('alpha', ['alpha_a', 'alpha_b']), packOf('beta', ['beta_a'])],
    baseRegistry: new Map(),
    roster: [],
    makeLoadTools: () => toolOf('load_tools'),
    mode,
  };
}

function defWith(packs: AgentPacks): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: '' } },
    packs,
    graph: {
      nodes: {
        start: { type: 'core:start' },
        end: { type: 'core:end' },
      },
      edges: [{ from: 'start', to: 'end' }],
    },
  };
}

describe('resolveCapabilitySet mode exposure', () => {
  test('mode preload defers tools of packs the mode does not select', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, beta: true, core: true }),
      universe({ id: 'focused', packs: { alpha: true } }),
    );
    expect(set.registry.get('alpha_a')?.exposure).toBe('direct');
    expect(set.registry.get('beta_a')?.exposure).toBe('deferred');
  });

  test('per-tool direct override beats mode deferral when the mode selects the pack', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: { exposure: { alpha_a: 'deferred' } }, beta: true, core: true }),
      universe({ id: 'focused', packs: { alpha: true } }),
    );
    expect(set.registry.get('alpha_a')?.exposure).toBe('deferred');
  });

  test('a mode without pack selection changes nothing', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, core: true }),
      universe({ id: 'empty', packs: {} }),
    );
    expect(set.registry.get('alpha_a')?.exposure).toBe('direct');
  });

  test('mode tools keep a strict subset and explain removed tools', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, beta: true, core: true }),
      universe({ id: 'scoped', tools: ['alpha_a'] }),
    );
    expect(set.registry.has('alpha_a')).toBe(true);
    expect(set.registry.has('alpha_b')).toBe(false);
    expect(set.registry.has('beta_a')).toBe(false);
    expect(
      set.explain.some(
        (entry) =>
          entry.item === 'beta_a' &&
          entry.status === 'disabled' &&
          entry.reason === 'mode:scoped tools',
      ),
    ).toBe(true);
  });

  test('mode without tools keeps every agent tool', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, beta: true, core: true }),
      universe({ id: 'inherit' }),
    );
    expect(set.registry.has('alpha_a')).toBe(true);
    expect(set.registry.has('beta_a')).toBe(true);
  });

  test('mode disabledTools remove tools; mode exposure overrides win', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, beta: true, core: true }),
      universe({
        id: 'scoped',
        packs: { alpha: true, beta: true },
        disabledTools: ['alpha_b'],
        exposure: { beta_a: 'deferred' },
      }),
    );
    expect(set.registry.has('alpha_b')).toBe(false);
    expect(set.registry.get('beta_a')?.exposure).toBe('deferred');
  });
});

describe('resolveCapabilitySet pack skills', () => {
  test('load_skill resolves a skill carried by an enabled pack', async () => {
    const carrier = registerPack(
      definePack<Record<string, unknown>, Record<string, unknown>>({
        name: 'carrier',
        version: '1.0.0',
        description: 'carrier pack',
        meta: { tools: [], skills: ['carrier-guide'], hasSettings: false },
        create: () => ({
          skills: [{ name: 'carrier-guide', description: 'guide', body: 'CARRIER BODY' }],
        }),
      }),
    );
    const universe: CapabilityUniverse = {
      registrations: [carrier],
      baseRegistry: new Map(),
      roster: [],
      makeLoadTools: () => toolOf('load_tools'),
      makeLoadSkill: (packOutputs) => [
        createLoadSkillTool(
          effectiveSkillRegistry(defWith({ carrier: true }), undefined, packOutputs),
        ),
      ],
    };
    const set = resolveCapabilitySet(defWith({ carrier: true, core: true }), universe);
    const load = set.registry.get('load_skill');
    expect(load).toBeDefined();
    const result = await load?.def.execute(
      { name: 'carrier-guide' },
      { cwd: '/', paths: { allow: [] } },
    );
    expect(result).toMatchObject({ instructions: 'CARRIER BODY', files: [] });
  });

  test('without the pack the skill registry stays empty', async () => {
    const set = resolveCapabilitySet(defWith({ core: true }), {
      registrations: [],
      baseRegistry: new Map(),
      roster: [],
      makeLoadTools: () => toolOf('load_tools'),
      makeLoadSkill: (packOutputs) => [
        createLoadSkillTool(
          effectiveSkillRegistry(defWith({ carrier: true }), undefined, packOutputs),
        ),
      ],
    });
    const load = set.registry.get('load_skill');
    const result = await load?.def.execute(
      { name: 'carrier-guide' },
      { cwd: '/', paths: { allow: [] } },
    );
    expect(result).toMatchObject({ error: true, code: 'NOT_FOUND' });
  });
});

describe('core services without the core pack', () => {
  test('a deferred tool grants the child load_tools even with core off', () => {
    const set = resolveCapabilitySet(
      defWith({ core: false, alpha: { exposure: { alpha_a: 'deferred' } } }),
      universe(undefined),
    );
    expect(set.registry.has('load_tools')).toBe(true);
    expect(set.registry.get('alpha_a')?.exposure).toBe('deferred');
  });

  test('nothing to reveal and core off keeps the service list empty', () => {
    const set = resolveCapabilitySet(defWith({ core: false, alpha: true }), universe(undefined));
    expect(set.registry.has('load_tools')).toBe(false);
  });

  test('a declared skill list grants load_skill even with core off', () => {
    const def: AgentDefinition = { ...defWith({ core: false }), skills: ['some-skill'] };
    const set = resolveCapabilitySet(def, {
      ...universe(undefined),
      makeLoadSkill: () => [toolOf('load_skill')],
    });
    expect(set.registry.has('load_skill')).toBe(true);
    expect(set.registry.has('load_tools')).toBe(false);
  });
});

function opTool(name: string, operations: string[]): ToolDefinition {
  return { ...toolOf(name), operations };
}

function packOfTools(name: string, tools: ToolDefinition[]): PackRegistration {
  return registerPack(
    definePack({
      name,
      version: '1.0.0',
      description: `${name} pack`,
      meta: {
        tools: tools.map((tool) => ({ name: tool.name, description: tool.description })),
        skills: [],
        hasSettings: false,
      },
      create: () => ({ tools }),
    }),
  );
}

describe('tools allowlist', () => {
  test('keeps listed tools and exemptions while stronger filters still win', () => {
    const deferredDelta = registerPack(
      definePack<Record<string, unknown>, Record<string, unknown>>({
        name: 'delta',
        version: '1.0.0',
        description: 'delta pack',
        meta: {
          tools: [{ name: 'delta_deferred', description: 'delta' }],
          skills: [],
          hasSettings: false,
        },
        create: () => ({ tools: [{ ...toolOf('delta_deferred'), exposure: 'deferred' }] }),
      }),
    );
    const set = resolveCapabilitySet(
      {
        ...defWith({
          alpha: { disabledTools: ['alpha_a'] },
          beta: true,
          gamma: true,
          delta: true,
          core: true,
        }),
        disallowedTools: ['beta_a'],
        tools: [
          'alpha_a',
          'beta_a',
          'gamma_shell',
          'delta_deferred',
          'hidden',
          'wait',
          'load_tools',
          'load_skill',
        ],
      },
      {
        registrations: [
          packOf('alpha', ['alpha_a', 'alpha_b']),
          packOf('beta', ['beta_a']),
          packOfTools('gamma', [opTool('gamma_shell', ['process'])]),
          packOf('core', ['core_tool']),
          deferredDelta,
        ],
        baseRegistry: new Map<string, ToolDefinition>([
          ['hidden', toolOf('hidden')],
          ['wait', { ...toolOf('wait'), group: 'control', interactive: true }],
          ['threads_history', toolOf('threads_history')],
        ]),
        roster: [],
        makeLoadTools: () => toolOf('load_tools'),
        makeLoadSkill: () => [toolOf('load_skill')],
        mode: { id: 'scoped', disabledTools: ['hidden'] },
        permissions: { process: 'deny' },
        sandbox: true,
      },
    );
    expect(set.registry.has('alpha_a')).toBe(false);
    expect(set.registry.has('alpha_b')).toBe(false);
    expect(set.registry.has('beta_a')).toBe(false);
    expect(set.registry.has('gamma_shell')).toBe(false);
    expect(set.registry.has('hidden')).toBe(false);
    expect(set.registry.has('wait')).toBe(false);
    expect(set.registry.get('delta_deferred')?.exposure).toBe('deferred');
    expect(set.registry.has('load_tools')).toBe(true);
    expect(set.registry.has('load_skill')).toBe(true);
    expect(set.registry.has('core_tool')).toBe(true);
    expect(set.registry.has('threads_history')).toBe(true);
    const alphaB = set.explain.filter((e) => e.kind === 'tool' && e.item === 'alpha_b').at(-1);
    expect(alphaB?.status).toBe('disabled');
    expect(alphaB?.reason).toBe('agent tools allowlist');
  });

  test('allowlisted agents do not gain a pack tool added later', () => {
    const universe: CapabilityUniverse = {
      registrations: [packOf('alpha', ['alpha_a', 'alpha_new'])],
      baseRegistry: new Map(),
      roster: [],
      makeLoadTools: () => toolOf('load_tools'),
    };
    const pinned = resolveCapabilitySet(
      { ...defWith({ alpha: true }), tools: ['alpha_a'] },
      universe,
    );
    const open = resolveCapabilitySet(defWith({ alpha: true }), universe);
    expect(pinned.registry.has('alpha_new')).toBe(false);
    expect(open.registry.has('alpha_new')).toBe(true);
  });

  test('allowlist removal under a deferred exposure default explains the ghosts', () => {
    const set = resolveCapabilitySet(
      {
        ...defWith({ alpha: true, beta: true, core: true }),
        exposureDefault: 'deferred',
        tools: ['alpha_a'],
      },
      universe(undefined),
    );
    expect(set.registry.has('alpha_a')).toBe(true);
    for (const name of ['alpha_b', 'beta_a']) {
      expect(set.registry.has(name)).toBe(false);
      const entry = set.explain.filter((e) => e.kind === 'tool' && e.item === name).at(-1);
      expect(entry?.status).toBe('disabled');
      expect(entry?.reason).toBe('agent tools allowlist');
      expect(set.boundaries.tools.get(name)).toBe('owner-disabled');
    }
  });
});

describe('capability subagent grants', () => {
  test('hides subagents of other agents from the roster', () => {
    const set = resolveCapabilitySet(defWith({}), {
      registrations: [],
      baseRegistry: new Map(),
      roster: [
        { id: 'top', name: 'Top', parentId: null },
        { id: 'own', name: 'Own', parentId: 'agent-1' },
        { id: 'foreign', name: 'Foreign', parentId: 'other' },
      ],
      makeLoadTools: () => toolOf('load_tools'),
    });
    expect(set.subagents.map((entry) => entry.id)).toEqual(['top', 'own']);
    expect(set.explain.some((entry) => entry.item === 'Foreign')).toBe(false);
  });
});

describe('capability boundaries', () => {
  test('separates owner-disabled, not-granted, and runtime-unavailable packs', () => {
    const set = resolveCapabilitySet(
      {
        ...defWith({ beta: true }),
        packDeclarations: { alpha: null, beta: true, ghost: true },
      },
      {
        registrations: [
          packOf('alpha', ['alpha_a']),
          packOf('beta', ['beta_a']),
          packOf('charlie', ['charlie_a']),
        ],
        baseRegistry: new Map(),
        roster: [],
        makeLoadTools: () => toolOf('load_tools'),
      },
    );
    expect(set.boundaries.packs.get('alpha')).toBe('owner-disabled');
    expect(set.boundaries.packs.get('beta')).toBe('enabled');
    expect(set.boundaries.packs.get('ghost')).toBe('runtime-unavailable');
    expect(set.boundaries.packs.get('charlie')).toBe('not-granted');
    expect(set.boundaries.tools.get('alpha_a')).toBe('owner-disabled');
    expect(set.boundaries.tools.get('charlie_a')).toBe('not-granted');
    const packExplain = set.explain
      .filter((entry) => entry.kind === 'pack')
      .map((entry) => entry.item)
      .sort();
    expect(packExplain).toEqual(['alpha', 'ghost']);
  });

  test('filtered discover cannot re-add tools withheld by any gate', () => {
    const discoverable = new Map<string, ToolDefinition>([
      ['allowed', toolOf('allowed')],
      ['blocked', toolOf('blocked')],
      ['sandboxed', { ...toolOf('sandboxed'), interactive: true }],
      ['denied', opTool('denied', ['process'])],
      ['mcp_off', { ...toolOf('mcp_off'), operations: ['mcp'], group: 'remote' }],
      ['mode_blocked', toolOf('mode_blocked')],
      ['not_listed', toolOf('not_listed')],
      ['alpha_off', toolOf('alpha_off')],
    ]);
    const set = resolveCapabilitySet(
      {
        ...defWith({ core: true }),
        disallowedTools: ['blocked'],
        tools: [
          'allowed',
          'blocked',
          'sandboxed',
          'denied',
          'mcp_off',
          'mode_blocked',
          'alpha_off',
        ],
      },
      {
        registrations: [packOf('alpha', ['alpha_off'])],
        baseRegistry: new Map(),
        roster: [],
        makeLoadTools: () => toolOf('load_tools'),
        discoverTool: (name) => discoverable.get(name),
        mode: { id: 'scoped', disabledTools: ['mode_blocked'] },
        permissions: { process: 'deny' },
        sandbox: true,
      },
    );
    expect(set.discoverTool?.('allowed')?.name).toBe('allowed');
    expect(set.discoverTool?.('blocked')).toBeUndefined();
    expect(set.discoverTool?.('sandboxed')).toBeUndefined();
    expect(set.discoverTool?.('denied')).toBeUndefined();
    expect(set.discoverTool?.('mcp_off')).toBeUndefined();
    expect(set.discoverTool?.('mode_blocked')).toBeUndefined();
    expect(set.discoverTool?.('not_listed')).toBeUndefined();
    expect(set.discoverTool?.('alpha_off')).toBeUndefined();
  });
});

describe('resolveCapabilitySet context rules', () => {
  function contextUniverse(opts: {
    sandbox?: boolean;
    permissions?: PermissionMap;
    tools?: ToolDefinition[];
  }): CapabilityUniverse {
    return {
      registrations: [packOfTools('alpha', opts.tools ?? [opTool('shell', ['process'])])],
      baseRegistry: new Map<string, ToolDefinition>([
        ['wait', { ...toolOf('wait'), group: 'control', interactive: true }],
      ]),
      roster: [],
      makeLoadTools: () => toolOf('load_tools'),
      ...(opts.sandbox !== undefined ? { sandbox: opts.sandbox } : {}),
      ...(opts.permissions !== undefined ? { permissions: opts.permissions } : {}),
    };
  }

  test('interactive tools are hidden from sandboxed runs and explained', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, core: true }),
      contextUniverse({
        sandbox: true,
      }),
    );
    expect(set.registry.has('wait')).toBe(false);
    const entry = set.explain.filter((e) => e.item === 'wait').at(-1);
    expect(entry?.status).toBe('denied-by-universe');
    expect(entry?.reason).toContain('no user to answer');
  });

  test('interactive tools stay in runs that have a user', () => {
    const set = resolveCapabilitySet(defWith({ alpha: true, core: true }), contextUniverse({}));
    expect(set.registry.has('wait')).toBe(true);
  });

  test('denied operations hide their tools, ask keeps them', () => {
    const set = resolveCapabilitySet(
      defWith({ alpha: true, core: true }),
      contextUniverse({
        tools: [opTool('shell', ['process']), opTool('fetch', ['network'])],
        permissions: { process: 'deny', network: 'ask' },
      }),
    );
    expect(set.registry.has('shell')).toBe(false);
    const entry = set.explain.filter((e) => e.item === 'shell').at(-1);
    expect(entry?.status).toBe('denied-by-permission');
    expect(entry?.reason).toContain('cannot lift a deny');
    expect(set.registry.has('fetch')).toBe(true);
  });
});

describe('boundaries tool reasons', () => {
  test('withheld tools carry the exact layer cause into load_tools', () => {
    const modeSet = resolveCapabilitySet(
      defWith({ alpha: true, beta: true, core: true }),
      universe({ id: 'scoped', tools: ['alpha_a'] }),
    );
    expect(modeSet.boundaries.toolReasons?.get('beta_a')).toBe('mode:scoped tools');
    expect(modeSet.boundaries.toolReasons?.get('alpha_b')).toBe('mode:scoped tools');
    expect(modeSet.boundaries.toolReasons?.has('alpha_a')).toBe(false);
    expect(modeSet.boundaries.toolReasons?.has('load_tools')).toBe(false);

    const allowlistSet = resolveCapabilitySet(
      { ...defWith({ alpha: true, beta: true, core: true }), tools: ['alpha_a', 'load_tools'] },
      universe(undefined),
    );
    expect(allowlistSet.boundaries.toolReasons?.get('beta_a')).toBe('agent tools allowlist');

    const overrideSet = resolveCapabilitySet(
      defWith({ alpha: { disabledTools: ['alpha_a'] }, beta: true, core: true }),
      universe(undefined),
    );
    expect(overrideSet.boundaries.toolReasons?.get('alpha_a')).toBe(
      'pack:alpha disabledTools override',
    );

    const load = createLoadToolsTool(projectToolRegistry(modeSet.registry), {
      boundaries: modeSet.boundaries,
    });
    const listing = load.execute({ exposure: 'none' }, {} as ToolContext) as {
      tools: Array<{ name: string; reason?: string }>;
    };
    const betaRow = listing.tools.find((row) => row.name === 'beta_a');
    expect(betaRow?.reason).toContain('excluded by mode "scoped"');
    expect(betaRow?.reason).toContain('next run');
    const result = load.execute({ names: ['beta_a'] }, {} as ToolContext) as {
      unavailableReasons: Record<string, string>;
    };
    expect(result.unavailableReasons.beta_a).toContain('excluded by mode "scoped"');
  });

  test('a mode cannot hide modes_list, and its refusal names the binding layer', () => {
    const modeSet = resolveCapabilitySet(defWith({ agents: true, core: true }), {
      ...universe({ id: 'scoped', tools: ['modes_switch'], disabledTools: ['modes_list'] }),
      registrations: [packOf('agents', ['modes_list', 'modes_switch', 'modes_create'])],
      modeSource: 'thread',
    });
    expect(modeSet.registry.has('modes_list')).toBe(true);
    expect(modeSet.registry.has('modes_switch')).toBe(true);
    expect(modeSet.registry.has('modes_create')).toBe(false);
    expect(modeSet.boundaries.toolReasons?.has('modes_list')).toBe(false);
    expect(modeSet.boundaries.modeSource).toBe('thread');

    const load = createLoadToolsTool(projectToolRegistry(modeSet.registry), {
      boundaries: modeSet.boundaries,
    });
    const listing = load.execute({ exposure: 'none' }, {} as ToolContext) as {
      tools: Array<{ name: string; reason?: string }>;
    };
    const hidden = listing.tools.find((row) => row.name === 'modes_create');
    expect(hidden?.reason).toContain('this thread binds the mode');
    expect(hidden?.reason).toContain('modes_switch');
  });

  test('an agent-level allowlist still hides modes_list', () => {
    const allowlistSet = resolveCapabilitySet(
      { ...defWith({ agents: true, core: true }), tools: ['modes_switch'] },
      {
        ...universe(undefined),
        registrations: [packOf('agents', ['modes_list', 'modes_switch'])],
      },
    );
    expect(allowlistSet.registry.has('modes_list')).toBe(false);
    expect(allowlistSet.registry.has('modes_switch')).toBe(true);
    expect(allowlistSet.boundaries.toolReasons?.get('modes_list')).toBe('agent tools allowlist');
  });
});

describe('workflow agent step tool policy', () => {
  test('removes workflow/orchestration/delegation packs, agents group and ask_user without sandbox', () => {
    const workflowTool = { ...toolOf('workflow_run'), group: 'workflows' };
    const orchestrationTool = { ...toolOf('orchestrate'), group: 'orchestration' };
    const agentTool = { ...toolOf('agents_spawn'), group: 'agents' };
    const askUser = { ...toolOf('ask_user'), group: 'control', interactive: true };
    const normal = { ...toolOf('read_file'), group: 'files' };
    const def = defWith({
      workflows: true,
      orchestration: true,
      agents: true,
      files: true,
      core: true,
    });
    const set = resolveCapabilitySet(def, {
      registrations: [
        packOfTools('workflows', [workflowTool]),
        packOfTools('orchestration', [orchestrationTool]),
        packOfTools('agents', [agentTool]),
        packOfTools('files', [normal]),
        packOfTools('core', [askUser]),
      ],
      baseRegistry: new Map(),
      roster: [],
      makeLoadTools: () => toolOf('load_tools'),
      toolPolicy: WORKFLOW_STEP_TOOL_POLICY,
      discoverTool: (name) =>
        [workflowTool, orchestrationTool, agentTool, askUser, normal].find(
          (entry) => entry.name === name,
        ),
    });
    expect(set.registry.has('workflow_run')).toBe(false);
    expect(set.registry.has('orchestrate')).toBe(false);
    expect(set.registry.has('agents_spawn')).toBe(false);
    expect(set.registry.has('ask_user')).toBe(false);
    expect(set.registry.has('read_file')).toBe(true);
    expect(set.discoverTool?.('workflow_run')).toBeUndefined();
    expect(set.discoverTool?.('read_file')?.name).toBe('read_file');
  });
});
