import { describe, expect, test } from 'bun:test';
import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { PackRegistration, PackSkill } from '../../domain/pack.ts';
import { definePack, registerPack } from '../../domain/pack.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { effectiveSkillRegistry, type PackRunOutput } from './pack-run.ts';
import { packCatalog } from './tool-names.ts';

const tool = (name: string): ToolDefinition => ({
  name,
  description: `${name} tool`,
  input: { type: 'object', properties: {} },
  execute: () => {
    throw new Error('not implemented');
  },
});

const halfWorkingPack: PackRegistration = registerPack(
  definePack({
    name: 'web',
    version: '1.0.0',
    description: 'declares more than a stubbed create returns',
    meta: {
      tools: [
        { name: 'web_search', description: 'search' },
        { name: 'fetch', description: 'fetch' },
        { name: 'browser_open', description: 'open' },
        { name: 'browser_snapshot', description: 'snapshot' },
      ],
      skills: ['browser'],
      hasSettings: false,
    },
    create: () => ({ tools: [tool('web_search'), tool('fetch')] }),
  }),
);

describe('pack catalog', () => {
  test('catalog lists declared meta.tools even when stubbed create returns fewer', () => {
    const entry = packCatalog([halfWorkingPack]).find((candidate) => candidate.name === 'web');
    const names = entry?.tools.map((toolItem) => toolItem.name) ?? [];
    expect(names).toEqual(['web_search', 'fetch', 'browser_open', 'browser_snapshot']);
    expect(entry?.skills).toContain('browser');
    expect(entry?.tools.every((toolItem) => toolItem.defaultGate === 'allow')).toBe(true);
  });

  test('catalog carries created tool input and output schemas', () => {
    const inputSchema = {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    };
    const outputSchema = { type: 'object', properties: { ok: { type: 'boolean' } } };
    const registration: PackRegistration = registerPack(
      definePack({
        name: 'schema_pack',
        version: '1.0.0',
        description: 'tools with schemas',
        meta: {
          tools: [{ name: 'typed_tool', description: 'typed' }],
          skills: [],
          hasSettings: false,
        },
        create: () => ({
          tools: [
            {
              name: 'typed_tool',
              description: 'typed',
              input: inputSchema,
              outputSchema,
              execute: () => ({ ok: true }),
            },
          ],
        }),
      }),
    );
    const entry = packCatalog([registration])[0];
    expect(entry?.tools[0]).toMatchObject({
      name: 'typed_tool',
      inputSchema,
      outputSchema,
    });
  });

  test('catalog projects flat action enums with per-action operations', () => {
    const inputSchema = {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['read', 'write', 'delete'] },
      },
      required: ['action'],
    };
    const registration: PackRegistration = registerPack(
      definePack({
        name: 'action_pack',
        version: '1.0.0',
        description: 'action tool',
        meta: {
          tools: [{ name: 'act', description: 'act' }],
          skills: [],
          hasSettings: false,
        },
        create: () => ({
          tools: [
            {
              name: 'act',
              description: 'act',
              input: inputSchema,
              operations: ['fs.write'],
              operationsFor: (input) => {
                const action = (input as { action?: unknown } | undefined)?.action;
                if (action === 'read') {
                  return ['fs.read'];
                }
                if (action === 'delete') {
                  return ['fs.write', 'network'];
                }
                return ['fs.write'];
              },
              execute: () => ({ ok: true }),
            },
          ],
        }),
      }),
    );
    const entry = packCatalog([registration])[0];
    expect(entry?.tools[0]?.defaultGate).toBe('ask');
    expect(entry?.tools[0]?.actions).toEqual([
      { name: 'read', operations: ['fs.read'], defaultGate: 'allow' },
      { name: 'write', operations: ['fs.write'], defaultGate: 'ask' },
      { name: 'delete', operations: ['fs.write', 'network'], defaultGate: 'ask' },
    ]);
  });

  test('catalog derives default gates from side effects when operations are absent', () => {
    const registration: PackRegistration = registerPack(
      definePack({
        name: 'gate_pack',
        version: '1.0.0',
        description: 'gate defaults',
        meta: {
          tools: [
            { name: 'reader', description: 'read' },
            { name: 'writer', description: 'write' },
          ],
          skills: [],
          hasSettings: false,
        },
        create: () => ({
          tools: [
            {
              name: 'reader',
              description: 'read',
              sideEffect: 'read',
              input: { type: 'object', properties: {} },
              execute: () => 'ok',
            },
            {
              name: 'writer',
              description: 'write',
              sideEffect: 'destructive',
              input: { type: 'object', properties: {} },
              execute: () => 'ok',
            },
          ],
        }),
      }),
    );
    const entry = packCatalog([registration])[0];
    expect(entry?.tools.find((toolItem) => toolItem.name === 'reader')?.defaultGate).toBe('allow');
    expect(entry?.tools.find((toolItem) => toolItem.name === 'writer')?.defaultGate).toBe('ask');
  });

  test('catalog keeps free-form action input schema without static action metadata', () => {
    const inputSchema = {
      type: 'object',
      properties: {
        instanceId: { type: 'string', minLength: 1 },
        action: { type: 'string', minLength: 1 },
      },
      required: ['instanceId', 'action'],
    };
    const registration: PackRegistration = registerPack(
      definePack({
        name: 'dynamic_action_pack',
        version: '1.0.0',
        description: 'dynamic action tool',
        meta: {
          tools: [{ name: 'automation_action', description: 'action' }],
          skills: [],
          hasSettings: false,
        },
        create: () => ({
          tools: [
            {
              name: 'automation_action',
              description: 'action',
              input: inputSchema,
              execute: () => ({ ok: true }),
            },
          ],
        }),
      }),
    );
    const entry = packCatalog([registration])[0];
    expect(entry?.tools[0]).toMatchObject({
      name: 'automation_action',
      inputSchema,
    });
    expect(entry?.tools[0]?.actions).toBeUndefined();
  });
});

function fsRegistry(names: string[]): SkillRegistry {
  return {
    list: () => names.map((name) => ({ name, description: 'fs skill' })),
    load: () => {
      throw new Error('not implemented');
    },
    loadFile: () => {
      throw new Error('not implemented');
    },
    reload: () => {},
  };
}

function packOutput(reg: PackRegistration, skills: PackSkill[]): PackRunOutput {
  return { reg, config: {}, tools: [], skills, notes: [], instructions: '' };
}

function defWithSkills(skills: string[]): AgentDefinition {
  return {
    id: 'agent',
    prompts: {},
    graph: {
      nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
      edges: [{ from: 'start', to: 'end' }],
    },
    skills,
  };
}

const browserSkill: PackSkill = { name: 'browser', description: 'd', body: 'load me' };

describe('effectiveSkillRegistry', () => {
  test('pack-embedded skills bypass the agent skill allowlist', async () => {
    const registry = effectiveSkillRegistry(
      defWithSkills(['org-skill']),
      fsRegistry(['org-skill', 'other-org']),
      [packOutput(halfWorkingPack, [browserSkill])],
    );
    const names = (await registry.list()).map((skill) => skill.name).sort();
    expect(names).toEqual(['browser', 'org-skill']);
  });

  test('pack skill is loadable by name', async () => {
    const registry = effectiveSkillRegistry(defWithSkills([]), undefined, [
      packOutput(halfWorkingPack, [browserSkill]),
    ]);
    const doc = (await registry.load('browser')) as { instructions: string };
    expect(doc.instructions).toBe('load me');
  });
});
