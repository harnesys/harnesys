import { describe, expect, test } from 'bun:test';
import type { AgentDefinition, SkillRegistry } from 'harnesys';
import { InMemoryRunEventStore } from 'harnesys';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import { type CapabilityLiveBox, runCapabilityUniverse } from './org-runtime-universe.ts';

function registryOf(names: string[]): SkillRegistry {
  return {
    list: () => names.map((name) => ({ name, description: `${name} skill`, origin: 'org' })),
    load: (id) => ({ name: id, description: `${id} skill`, instructions: `body ${id}` }),
    loadFile: () => ({ path: 'SKILL.md', content: 'body' }),
    reload: () => undefined,
  };
}

function pluginCapturing(target: SkillRegistry[], initial: SkillRegistry): OrgPluginWiring {
  return {
    view: {
      roster: () => [],
      resolvePluginAgent: () => undefined,
      hooksFor: () => [],
      binDirsFor: () => [],
    },
    skills: initial,
    baseTools: [],
    makeRegistry: () => new Map(),
    makeLoadSkill: (registry) => {
      target.push(registry);
      return [];
    },
    listMcp: async () => [],
    applyMcp: async () => {},
    close: async () => {},
  };
}

const AGENT: AgentDefinition = {
  id: 'agent-live',
  prompts: {},
  graph: { nodes: {}, edges: [] },
  skills: ['alpha'],
};

describe('runCapabilityUniverse live settings and skills', () => {
  test('makeLoadSkill reads the shared live box on every resolution', async () => {
    const initial = registryOf(['alpha', 'beta']);
    const updated = registryOf(['alpha', 'gamma']);
    const box: CapabilityLiveBox = {
      skills: initial,
      skillsPolicy: 'restricted',
      skillsEnabled: true,
    };
    const passed: SkillRegistry[] = [];
    const universe = runCapabilityUniverse({
      plugin: pluginCapturing(passed, initial),
      threadId: 'thread-1',
      agentDef: AGENT,
      skills: initial,
      prepared: { thread: { kind: 'chat' } },
      settings: { skillsPolicy: 'restricted', skillsEnabled: true },
      live: box,
      agents: { list: () => [] },
      packRegistrations: [],
      events: new InMemoryRunEventStore(),
      discoverTool: () => undefined,
    });

    universe.makeLoadSkill?.([]);
    expect((await passed[0]?.list())?.map((skill) => skill.name)).toEqual(['alpha']);

    box.skillsPolicy = 'open';
    universe.makeLoadSkill?.([]);
    expect((await passed[1]?.list())?.map((skill) => skill.name)).toEqual(['alpha', 'beta']);

    box.skills = updated;
    universe.makeLoadSkill?.([]);
    expect((await passed[2]?.list())?.map((skill) => skill.name)).toEqual(['alpha', 'gamma']);
  });
});
