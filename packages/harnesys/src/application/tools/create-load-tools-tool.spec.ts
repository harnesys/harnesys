import { describe, expect, test } from 'bun:test';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CapabilityBoundaries } from '../tool-availability.ts';
import { createLoadToolsTool } from './create-load-tools-tool.ts';

const ctx = {} as ToolContext;

function echoDef(name: string): ToolDefinition {
  return tool(name, {
    description: `def of ${name}`,
    exposure: 'deferred',
    input: { type: 'object', properties: {} },
    execute: () => ({ ok: true }),
  });
}

describe('createLoadToolsTool', () => {
  test('resolves unknown names through discover and registers them', () => {
    const registry = new Map<string, ToolDefinition>();
    const load = createLoadToolsTool(registry, {
      discover: (name) => (name === 'everything__echo' ? echoDef(name) : undefined),
    });
    const result = load.execute({ names: ['everything__echo'] }, ctx) as {
      loaded: string[];
      unknown: string[];
      tools: Array<{ name: string }>;
    };
    expect(result.loaded).toEqual(['everything__echo']);
    expect(result.unknown).toEqual([]);
    expect(registry.has('everything__echo')).toBe(true);
  });

  test('keeps names unknown when discover has no match', () => {
    const registry = new Map<string, ToolDefinition>();
    const load = createLoadToolsTool(registry, { discover: () => undefined });
    const result = load.execute({ names: ['nope'] }, ctx) as {
      loaded: string[];
      unknown: string[];
    };
    expect(result.unknown).toEqual(['nope']);
    expect(registry.has('nope')).toBe(false);
  });

  test('without discover behaves as before', () => {
    const registry = new Map<string, ToolDefinition>();
    registry.set('known', echoDef('known'));
    const load = createLoadToolsTool(registry);
    const result = load.execute({ names: ['known', 'ghost'] }, ctx) as {
      loaded: string[];
      unknown: string[];
    };
    expect(result.loaded).toEqual(['known']);
    expect(result.unknown).toEqual(['ghost']);
  });

  test('classifies withheld names instead of treating them as unknown', () => {
    const registry = new Map<string, ToolDefinition>();
    registry.set('known', echoDef('known'));
    const boundaries: CapabilityBoundaries = {
      packs: new Map(),
      tools: new Map([
        ['knownx', 'owner-disabled'],
        ['later', 'deferred'],
        ['elsewhere', 'runtime-unavailable'],
      ]),
      skills: new Map(),
    };
    const load = createLoadToolsTool(registry, { boundaries });
    const result = load.execute({ names: ['knownx', 'later', 'elsewhere', 'mystery'] }, ctx) as {
      loaded: string[];
      unknown: string[];
      unavailable?: Record<string, string[]>;
      suggestions?: Record<string, string[]>;
    };
    expect(result.loaded).toEqual([]);
    expect(result.unknown).toEqual(['mystery']);
    expect(result.unavailable?.['owner-disabled']).toEqual(['knownx']);
    expect(result.unavailable?.deferred).toEqual(['later']);
    expect(result.unavailable?.['runtime-unavailable']).toEqual(['elsewhere']);
    expect(result.suggestions?.knownx).toBeUndefined();
  });
});
