import { describe, expect, test } from 'bun:test';
import type {
  AgentDefinition,
  AgentPacks,
  PackAssignment,
  PackRegistration,
  ToolDefinition,
} from 'harnesys';
import { definePack, registerPack } from 'harnesys';
import { packInventoryOf } from './pack-inventory.ts';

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

function agentOf(
  packs: AgentPacks,
  packDeclarations: Record<string, PackAssignment | null> = packs,
  tools?: string[],
): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: {},
    packs,
    packDeclarations,
    ...(tools !== undefined ? { tools } : {}),
    graph: {
      nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
      edges: [{ from: 'start', to: 'end' }],
    },
  };
}

const FILES = packOf('files', ['read_file', 'write_file']);
const SHELL = packOf('shell', ['shell']);

describe('packInventoryOf', () => {
  test('without an agent every registered pack is enabled and untrimmed', async () => {
    const groups = await packInventoryOf({ packRegistrations: () => [FILES, SHELL] });
    const files = groups.find((group) => group.source === 'pack:files');
    expect(files?.tools.map((tool) => tool.name)).toEqual(['read_file', 'write_file']);
    expect(files?.availability).toBe('enabled');
    expect(files?.disabledTools).toBeUndefined();
  });

  test('owner-disabled, not-granted and enabled packs are distinct', async () => {
    const groups = await packInventoryOf(
      { packRegistrations: () => [FILES, SHELL] },
      agentOf(
        { files: { disabledTools: ['write_file'] } },
        { files: { disabledTools: ['write_file'] }, shell: null },
      ),
    );
    const files = groups.find((group) => group.source === 'pack:files');
    expect(files?.availability).toBe('enabled');
    expect(files?.tools.map((tool) => tool.name)).toEqual(['read_file']);
    expect(files?.disabledTools).toEqual([
      { name: 'write_file', reason: 'disabled in pack override' },
    ]);
    const shell = groups.find((group) => group.source === 'pack:shell');
    expect(shell?.availability).toBe('owner-disabled');
    expect(shell?.tools.map((tool) => tool.name)).toEqual(['shell']);
    expect(shell?.reason).toContain('owner-disabled');
  });

  test('a pack absent from declarations is not-granted with toolCount only', async () => {
    const groups = await packInventoryOf(
      { packRegistrations: () => [FILES, SHELL] },
      agentOf({ files: true }, { files: true }),
    );
    const shell = groups.find((group) => group.source === 'pack:shell');
    expect(shell?.availability).toBe('not-granted');
    expect(shell?.tools).toEqual([]);
    expect(shell?.toolCount).toBe(1);
    expect(shell?.reason).toContain('not granted');
  });

  test('a granted pack the host does not provide is runtime-unavailable', async () => {
    const groups = await packInventoryOf(
      { packRegistrations: () => [FILES] },
      agentOf({ files: true, ghost: true }, { files: true, ghost: true }),
    );
    const ghost = groups.find((group) => group.source === 'pack:ghost');
    expect(ghost?.availability).toBe('runtime-unavailable');
    expect(ghost?.reason).toContain('unavailable at runtime');
  });

  test('agent disallowedTools are reported in disabledTools', async () => {
    const agent = {
      ...agentOf({ files: true }, { files: true }),
      disallowedTools: ['write_file'],
    };
    const groups = await packInventoryOf({ packRegistrations: () => [FILES] }, agent);
    const files = groups.find((group) => group.source === 'pack:files');
    expect(files?.tools.map((tool) => tool.name)).toEqual(['read_file']);
    expect(files?.disabledTools).toEqual([{ name: 'write_file', reason: 'agent disallowedTools' }]);
  });

  test('falls back to agent.packs when packDeclarations is absent', async () => {
    const agent: AgentDefinition = {
      id: 'agent-1',
      prompts: {},
      packs: { files: true },
      graph: {
        nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
        edges: [{ from: 'start', to: 'end' }],
      },
    };
    const groups = await packInventoryOf({ packRegistrations: () => [FILES] }, agent);
    const files = groups.find((group) => group.source === 'pack:files');
    expect(files?.availability).toBe('enabled');
    expect(files?.tools.map((tool) => tool.name)).toEqual(['read_file', 'write_file']);
  });

  test('the allowlist annotates allowed tools without hiding the rest', async () => {
    const groups = await packInventoryOf(
      { packRegistrations: () => [FILES] },
      agentOf({ files: true }, { files: true }, ['read_file']),
    );
    const files = groups.find((group) => group.source === 'pack:files');
    expect(files?.tools.map((tool) => tool.name)).toEqual(['read_file', 'write_file']);
    expect(files?.allowed).toEqual(['read_file']);
  });

  test('host run-context tools are inventoried as host tools', async () => {
    const groups = await packInventoryOf(
      { packRegistrations: () => [FILES] },
      agentOf({ files: true }, { files: true }),
    );
    const host = groups.find((group) => group.source === 'host');
    expect(host?.tools.map((tool) => tool.name)).toContain('threads_history');
    expect(host?.availability).toBe('enabled');
  });

  test('invalid pack values are misconfigured, not owner-disabled', async () => {
    const agent: AgentDefinition = {
      ...agentOf({}, { files: null }),
      packConfigIssues: [{ pack: 'files', reason: 'disabledTools must be an array of strings' }],
    };
    const groups = await packInventoryOf({ packRegistrations: () => [FILES] }, agent);
    const files = groups.find((group) => group.source === 'pack:files');
    expect(files?.availability).toBe('misconfigured');
    expect(files?.reason).toContain('invalid pack configuration');
    expect(files?.reason).toContain('disabledTools');
  });
});
