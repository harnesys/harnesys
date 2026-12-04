import { afterEach, describe, expect, test } from 'bun:test';
import { InMemoryRunEventStore } from '../adapters/in-memory-run-event-store.ts';
import { InMemoryRunLifecycleStore } from '../adapters/in-memory-run-lifecycle-store.ts';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { PackRegistration } from '../domain/pack.ts';
import { definePack, registerPack } from '../domain/pack.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { bindCapabilitySetTools, makeLoadSkillServiceTools } from './agent-identity.ts';
import {
  type CapabilityUniverse,
  projectToolRegistry,
  type RunRegistry,
  resolveCapabilitySet,
  sandboxUniverse,
} from './capability-set.ts';
import { createRuntime } from './create-runtime.ts';
import type { GraphOpts } from './graph.ts';
import { prepareHandoff } from './graph-handoff.ts';
import { inheritedCapabilityUniverse } from './graph-spawn.ts';
import { delegateHookAgent } from './hooks/delegate-agent.ts';
import { fallbackScope, type PackRunOutput } from './packs/pack-run.ts';
import { createLoadToolsTool } from './tools/create-load-tools-tool.ts';

const CTX = {} as never;
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function toolOf(name: string, extra: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    name,
    description: `${name} tool`,
    input: { type: 'object', properties: {} },
    execute: () => 'done',
    ...extra,
  };
}

function opTool(name: string, operations: string[]): ToolDefinition {
  return toolOf(name, { operations });
}

function mcpTool(name: string, server: string): ToolDefinition {
  return toolOf(name, { operations: ['mcp'], group: server });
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
      create: () => ({ tools: tools.map((tool) => toolOf(tool)) }),
    }),
  );
}

function packWithSkill(name: string, skillName: string): PackRegistration {
  return registerPack(
    definePack({
      name,
      version: '1.0.0',
      description: `${name} pack`,
      meta: { tools: [], skills: [skillName], hasSettings: false },
      create: () => ({
        skills: [{ name: skillName, description: skillName, body: `${skillName} body` }],
      }),
    }),
  );
}

function fsSkillsOf(docs: Record<string, string>): SkillRegistry {
  return {
    list: () => Object.keys(docs).map((name) => ({ name, description: name })),
    load: (id) => {
      const instructions = docs[id];
      if (instructions === undefined) {
        throw new Error(`unknown skill ${id}`);
      }
      return { name: id, description: id, instructions, files: [] };
    },
    loadFile: (_id, relPath) => ({ path: relPath, content: '' }),
    reload: () => undefined,
  };
}

function packOutput(reg: PackRegistration): PackRunOutput {
  const created = reg.pack.create({ ports: reg.ports ?? {}, spec: {}, scope: fallbackScope() });
  return {
    reg,
    config: {},
    tools: created.tools ?? [],
    skills: created.skills ?? [],
    notes: [],
  };
}

function childAgent(extra: Partial<AgentDefinition> = {}): AgentDefinition {
  return {
    id: 'child',
    prompts: {},
    graph: {
      nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
      edges: [{ from: 'start', to: 'end' }],
    },
    ...extra,
  };
}

function fakeParent(overrides: Partial<GraphOpts> = {}): GraphOpts {
  return {
    agent: childAgent({ id: 'parent' }),
    input: null,
    state: new InMemoryRuntimeState('thread-parent'),
    models: [],
    toolRegistry: new Map(),
    plan: { nodes: {}, edgesByFrom: new Map(), order: [] },
    toolMessages: 'barrier',
    agents: { resolve: () => undefined, list: () => [] },
    ...overrides,
  };
}

function capabilityTools(): (registry: RunRegistry) => ToolDefinition {
  return (registry) => createLoadToolsTool(projectToolRegistry(registry));
}

const discoverable = new Map<string, ToolDefinition>([
  ['allowed', toolOf('allowed')],
  ['blocked', toolOf('blocked')],
  ['sandboxed', toolOf('sandboxed', { interactive: true })],
  ['denied', opTool('denied', ['process'])],
  ['mcp_off', mcpTool('mcp_off', 'remote')],
  ['mode_blocked', toolOf('mode_blocked')],
  ['not_listed', toolOf('not_listed')],
  ['alpha_off', toolOf('alpha_off')],
]);

function gatedSet() {
  const def = childAgent({
    packs: { core: true },
    disallowedTools: ['blocked'],
    tools: ['allowed', 'blocked', 'sandboxed', 'denied', 'mcp_off', 'mode_blocked', 'alpha_off'],
  });
  return resolveCapabilitySet(def, {
    registrations: [packOf('alpha', ['alpha_off'])],
    baseRegistry: new Map([
      ['allowed', discoverable.get('allowed') as ToolDefinition],
      ['blocked', discoverable.get('blocked') as ToolDefinition],
      ['sandboxed', discoverable.get('sandboxed') as ToolDefinition],
      ['denied', discoverable.get('denied') as ToolDefinition],
      ['mcp_off', discoverable.get('mcp_off') as ToolDefinition],
    ]),
    roster: [],
    makeLoadTools: capabilityTools(),
    makeLoadSkill: (outputs) => makeLoadSkillServiceTools(def, undefined, outputs),
    discoverTool: (name) => discoverable.get(name),
    mode: { id: 'scoped', disabledTools: ['mode_blocked'] },
    permissions: { process: 'deny' },
    sandbox: true,
  });
}

describe('runtime capability wiring', () => {
  test('load_tools cannot discover tools withheld by any capability gate', () => {
    const set = gatedSet();
    const registry = new Map(
      [...set.registry].map(([name, entry]) => [name, { ...entry.def, exposure: entry.exposure }]),
    );
    bindCapabilitySetTools(childAgent({ packs: { core: true } }), set, registry, undefined);
    const load = registry.get('load_tools');
    expect(load).toBeDefined();
    const result = load?.execute(
      {
        names: [
          'allowed',
          'blocked',
          'sandboxed',
          'denied',
          'mcp_off',
          'mode_blocked',
          'alpha_off',
          'not_listed',
        ],
      },
      CTX,
    ) as {
      loaded: string[];
      unknown: string[];
      unavailable?: Record<string, string[]>;
    };
    expect(result.loaded).toEqual(['allowed']);
    expect(registry.has('blocked')).toBe(false);
    expect(registry.has('sandboxed')).toBe(false);
    expect(registry.has('denied')).toBe(false);
    expect(registry.has('mcp_off')).toBe(false);
    expect(registry.has('mode_blocked')).toBe(false);
    expect(registry.has('alpha_off')).toBe(false);
    expect(registry.has('not_listed')).toBe(false);
    expect(result.unavailable?.['owner-disabled']).toContain('blocked');
    expect(result.unavailable?.['runtime-unavailable']).toContain('sandboxed');
    expect(result.unavailable?.['permission-denied']).toContain('denied');
    expect(result.unavailable?.['not-granted']).toContain('mcp_off');
    expect(result.unavailable?.['not-granted']).toContain('alpha_off');
    expect(result.unknown).toContain('not_listed');
  });

  test('an allowlisted child keeps only listed tools and core services in both universes', () => {
    const coreReg = packOf('core', []);
    const alphaReg = packOf('alpha', ['alpha_a', 'alpha_b']);
    const child = childAgent({
      packs: { core: true, alpha: true },
      tools: ['alpha_a'],
    });
    const hostUniverse: CapabilityUniverse = {
      registrations: [coreReg, alphaReg],
      baseRegistry: new Map([['host_extra', toolOf('host_extra')]]),
      roster: [],
      makeLoadTools: capabilityTools(),
      makeLoadSkill: (outputs) => makeLoadSkillServiceTools(child, undefined, outputs),
    };
    const universeSet = resolveCapabilitySet(child, sandboxUniverse(hostUniverse, {}));
    const universeRegistry = new Map(
      [...universeSet.registry].map(([name, entry]) => [
        name,
        { ...entry.def, exposure: entry.exposure },
      ]),
    );
    bindCapabilitySetTools(child, universeSet, universeRegistry, undefined);

    const parent = fakeParent({
      toolRegistry: new Map([
        ['alpha_a', toolOf('alpha_a')],
        ['alpha_b', toolOf('alpha_b')],
        ['host_extra', toolOf('host_extra')],
      ]),
      packOutputs: new Map([
        [coreReg.pack.name, packOutput(coreReg)],
        [alphaReg.pack.name, packOutput(alphaReg)],
      ]),
    });
    const inheritedSet = resolveCapabilitySet(
      child,
      inheritedCapabilityUniverse(parent, child, { sandbox: true }),
    );
    const inheritedRegistry = new Map(
      [...inheritedSet.registry].map(([name, entry]) => [
        name,
        { ...entry.def, exposure: entry.exposure },
      ]),
    );
    bindCapabilitySetTools(child, inheritedSet, inheritedRegistry, undefined);

    for (const registry of [universeRegistry, inheritedRegistry]) {
      expect(registry.has('alpha_a')).toBe(true);
      expect(registry.has('alpha_b')).toBe(false);
      expect(registry.has('host_extra')).toBe(false);
      expect(registry.has('load_tools')).toBe(true);
      expect(registry.has('load_skill')).toBe(true);
      expect(registry.has('Skill')).toBe(true);
      const load = registry.get('load_tools');
      const result = load?.execute({ names: ['alpha_b', 'host_extra'] }, CTX) as {
        loaded: string[];
      };
      expect(result.loaded).toEqual([]);
      expect(registry.has('alpha_b')).toBe(false);
      expect(registry.has('host_extra')).toBe(false);
    }
  });

  test('handoff builds the target boundaries, filtered load_tools and capability note', async () => {
    const target = childAgent({
      id: 'target',
      model: { provider: 'prov', model: 'test' },
      disallowedTools: ['blocked'],
    });
    const parent = fakeParent({
      toolRegistry: new Map([
        ['allowed', toolOf('allowed')],
        ['blocked', toolOf('blocked')],
        ['mcp_off', mcpTool('mcp_off', 'remote')],
      ]),
      agents: {
        resolve: (id) => (id === target.id ? target : undefined),
        list: () => [{ id: target.id, name: target.id }],
      },
    });
    const prepared = prepareHandoff(
      { type: 'control:handoff', agentId: target.id, input: '$input' },
      parent,
      { input: 'go', state: {}, output: null, resume: null },
    );
    expect(prepared.toolRegistry.has('allowed')).toBe(true);
    expect(prepared.toolRegistry.has('blocked')).toBe(false);
    expect(prepared.toolRegistry.has('mcp_off')).toBe(false);
    expect(prepared.capabilitySet.boundaries.tools.get('blocked')).toBe('owner-disabled');
    expect(prepared.capabilitySet.boundaries.tools.get('mcp_off')).toBe('not-granted');
    const load = prepared.toolRegistry.get('load_tools');
    const result = load?.execute({ names: ['blocked', 'mcp_off'] }, CTX) as {
      loaded: string[];
    };
    expect(result.loaded).toEqual([]);
    const notes = (
      await Promise.all(
        prepared.capabilityNotes.map((provider) =>
          provider({
            agentId: target.id,
            runId: 'run',
            sessionId: 'session',
            nodeId: 'node',
            steps: 0,
            state: {},
          }),
        ),
      )
    ).flat();
    expect(notes.some((note) => note.text.includes('blocked — agent disallowedTools'))).toBe(true);
  });

  test('hook delegates replace parent capability notes with their own boundaries', async () => {
    const parentCapabilityNote = () => [{ tag: 'capabilities', text: 'parent-only' }];
    const hostNote = () => [{ tag: 'host', text: 'host-note' }];
    const child = childAgent({ disallowedTools: ['blocked'] });
    const parent = fakeParent({
      toolRegistry: new Map([
        ['allowed', toolOf('allowed')],
        ['blocked', toolOf('blocked')],
        ['mcp_off', mcpTool('mcp_off', 'remote')],
      ]),
      notes: [hostNote],
      capabilityNotes: [parentCapabilityNote],
    });
    const captured: GraphOpts[] = [];
    const runChild = (opts: GraphOpts): AsyncIterable<Event> => ({
      [Symbol.asyncIterator]: () => {
        captured.push(opts);
        return { next: async () => ({ done: true as const, value: undefined }) };
      },
    });
    await delegateHookAgent({ parent, def: child, prompt: 'do it', runChild });
    const opts = captured[0];
    expect(opts).toBeDefined();
    expect(opts?.notes).toEqual(parent.notes);
    const childNotes = (
      await Promise.all(
        (opts?.capabilityNotes ?? []).map((provider) =>
          provider({
            agentId: child.id,
            runId: 'run',
            sessionId: 'session',
            nodeId: 'node',
            steps: 0,
            state: {},
          }),
        ),
      )
    ).flat();
    expect(childNotes.some((note) => note.text.includes('parent-only'))).toBe(false);
    expect(childNotes.some((note) => note.text.includes('blocked — agent disallowedTools'))).toBe(
      true,
    );
    expect(opts?.capabilitySet?.boundaries.tools.get('blocked')).toBe('owner-disabled');
    expect(opts?.capabilitySet?.boundaries.tools.get('mcp_off')).toBe('not-granted');
    expect(opts?.toolRegistry?.has('allowed')).toBe(true);
    expect(opts?.toolRegistry?.has('blocked')).toBe(false);
    expect(opts?.toolRegistry?.has('mcp_off')).toBe(false);
    expect(opts?.capabilitySet).toBeDefined();
    expect(opts?.capabilityNotes?.length).toBe(1);
  });

  test('delegated spawn binds load_skill to the child skill list and boundaries', async () => {
    const fsSkills = fsSkillsOf({ parent_skill: 'parent body', child_skill: 'child body' });
    const core = packOf('core', []);
    const alpha = packWithSkill('alpha', 'pack_skill');
    const child = childAgent({
      packs: { core: true, alpha: false },
      skills: ['child_skill'],
    });
    const parent = fakeParent({
      agent: childAgent({ id: 'parent', skills: ['parent_skill'] }),
      skills: fsSkills,
      packOutputs: new Map([
        [core.pack.name, packOutput(core)],
        [alpha.pack.name, packOutput(alpha)],
      ]),
    });
    const set = resolveCapabilitySet(
      child,
      inheritedCapabilityUniverse(parent, child, { sandbox: true }),
    );
    const registry = new Map(
      [...set.registry].map(([name, entry]) => [name, { ...entry.def, exposure: entry.exposure }]),
    );
    bindCapabilitySetTools(child, set, registry, parent.skills);
    const load = registry.get('load_skill');
    expect(await load?.execute({ name: 'child_skill' }, CTX)).toMatchObject({
      instructions: 'child body',
    });
    expect(await load?.execute({ name: 'parent_skill' }, CTX)).toMatchObject({
      code: 'SKILL_NOT_ENABLED',
    });
    expect(await load?.execute({ name: 'pack_skill' }, CTX)).toMatchObject({
      code: 'SKILL_OWNER_DISABLED',
    });
  });

  test('handoff binds load_skill to the target skill list, not the parent one', async () => {
    const fsSkills = fsSkillsOf({ parent_skill: 'parent body', target_skill: 'target body' });
    const target = childAgent({
      id: 'target',
      model: { provider: 'prov', model: 'test' },
      skills: ['target_skill'],
    });
    const parent = fakeParent({
      agent: childAgent({ id: 'parent', skills: ['parent_skill'] }),
      skills: fsSkills,
      agents: {
        resolve: (id) => (id === target.id ? target : undefined),
        list: () => [{ id: target.id, name: target.id }],
      },
    });
    const prepared = prepareHandoff(
      { type: 'control:handoff', agentId: target.id, input: '$input' },
      parent,
      { input: 'go', state: {}, output: null, resume: null },
    );
    const load = prepared.toolRegistry.get('load_skill');
    expect(await load?.execute({ name: 'target_skill' }, CTX)).toMatchObject({
      instructions: 'target body',
    });
    expect(await load?.execute({ name: 'parent_skill' }, CTX)).toMatchObject({
      code: 'SKILL_NOT_ENABLED',
    });
  });

  test('hook delegate binds load_skill to the child skill list, not the parent one', async () => {
    const fsSkills = fsSkillsOf({ parent_skill: 'parent body', child_skill: 'child body' });
    const child = childAgent({ skills: ['child_skill'] });
    const parent = fakeParent({
      agent: childAgent({ id: 'parent', skills: ['parent_skill'] }),
      skills: fsSkills,
    });
    const captured: GraphOpts[] = [];
    const runChild = (opts: GraphOpts): AsyncIterable<Event> => ({
      [Symbol.asyncIterator]: () => {
        captured.push(opts);
        return { next: async () => ({ done: true as const, value: undefined }) };
      },
    });
    await delegateHookAgent({ parent, def: child, prompt: 'do it', runChild });
    const load = captured[0]?.toolRegistry?.get('load_skill');
    expect(await load?.execute({ name: 'child_skill' }, CTX)).toMatchObject({
      instructions: 'child body',
    });
    expect(await load?.execute({ name: 'parent_skill' }, CTX)).toMatchObject({
      code: 'SKILL_NOT_ENABLED',
    });
  });

  test('direct runtime start and run inject the capability note', async () => {
    const bodies: string[] = [];
    globalThis.fetch = Object.assign(
      async (_url: unknown, init?: { body?: unknown }) => {
        bodies.push(String(init?.body ?? ''));
        return sseResponse('done');
      },
      { preconnect: () => {} },
    );
    const agent: AgentDefinition = {
      id: 'wired',
      prompts: { main: { instructions: 'work' } },
      model: { provider: 'prov', model: 'test' },
      disallowedTools: ['echo'],
      graph: {
        nodes: {
          start: { type: 'core:start' },
          think: {
            type: 'llm:generate',
            prompt: 'main',
            messages: '$state.messages',
            tools: [],
          },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'think' },
          { from: 'think', to: 'end' },
        ],
      },
    };
    const models: ModelsPort = {
      get: async () => ({
        name: 'prov',
        driver: 'openai-compatible',
        apiUrl: 'http://127.0.0.1:9/v1',
        enabled: true,
        model: { name: 'test', context_length: 128000 },
      }),
    };
    const events = new InMemoryRunEventStore();
    const runtime = await createRuntime({
      models,
      tools: [toolOf('echo')],
      agents: { resolve: () => agent, list: () => [] },
      lifecycle: new InMemoryRunLifecycleStore(events),
      events,
    });
    const startState = new InMemoryRuntimeState('thread-start');
    for await (const _ of runtime.start(agent, { input: 'hi', state: startState })) {
      // drain
    }
    const runState = new InMemoryRuntimeState('thread-run');
    await runtime.run(agent, { input: 'hi', state: runState });
    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(body).toContain('<capabilities>');
      expect(body).toContain('echo — agent disallowedTools');
    }
    await runtime.close();
  });
});

function sseResponse(content: string): Response {
  const encoder = new TextEncoder();
  const chunks = [
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'test',
      choices: [{ index: 0, delta: { role: 'assistant', content } }],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'test',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    }),
  ];
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
