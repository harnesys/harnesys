import { describe, expect, test } from 'bun:test';
import type { ToolDefinition } from '../../ports/tools.ts';
import { formatDeferredSummary, LOAD_TOOLS_NAME, resolveProgressiveTools } from './exposure.ts';

function def(name: string, exposure?: 'direct' | 'deferred', source?: string): ToolDefinition {
  return {
    name,
    description: `${name} desc`,
    input: { type: 'object' },
    exposure,
    source,
    execute: () => undefined,
  };
}

function registryOf(...defs: ToolDefinition[]): Map<string, ToolDefinition> {
  return new Map(defs.map((d) => [d.name, d]));
}

describe('resolveProgressiveTools', () => {
  test('all-direct resolved list passes through unchanged', () => {
    const registry = registryOf(def('a'), def('b'));
    const out = resolveProgressiveTools(['a', 'b'], registry, []);
    expect(out.toolNames).toEqual(['a', 'b']);
    expect(out.deferredPending).toEqual([]);
  });

  test('deferred tools are withheld until loaded', () => {
    const registry = registryOf(def('a'), def('browser', 'deferred'), def(LOAD_TOOLS_NAME));
    const out = resolveProgressiveTools(['a', 'browser', LOAD_TOOLS_NAME], registry, []);
    expect(out.deferredPending).toEqual(['browser']);
    expect(out.toolNames).toEqual(['a', LOAD_TOOLS_NAME]);
  });

  test('loaded deferred tools return to the model under graph allowlist', () => {
    const registry = registryOf(def('a'), def('browser', 'deferred'), def(LOAD_TOOLS_NAME));
    const out = resolveProgressiveTools(['a', LOAD_TOOLS_NAME], registry, ['browser']);
    expect(out.toolNames).toEqual(['a', LOAD_TOOLS_NAME, 'browser']);
    expect(out.deferredPending).toEqual([]);
  });

  test('loaded names outside the registry are ignored', () => {
    const registry = registryOf(def('a'), def(LOAD_TOOLS_NAME));
    const out = resolveProgressiveTools(['a'], registry, ['ghost']);
    expect(out.toolNames).toEqual(['a']);
  });

  test('load_tools is appended when the agent grants it but node omits it', () => {
    const registry = registryOf(def('a'), def('browser', 'deferred'), def(LOAD_TOOLS_NAME));
    const out = resolveProgressiveTools(['a', 'browser'], registry, []);
    expect(out.toolNames).toEqual(['a', LOAD_TOOLS_NAME]);
  });

  test('without load_tools grant nothing is deferred', () => {
    const registry = registryOf(def('a'), def('browser', 'deferred'));
    const out = resolveProgressiveTools(['a', 'browser'], registry, []);
    expect(out.deferredPending).toEqual([]);
    expect(out.toolNames).toEqual(['a', 'browser']);
  });
});

describe('formatDeferredSummary', () => {
  test('names no catalog tool and counts exactly the deferred-pending set', () => {
    const registry = registryOf(
      def(LOAD_TOOLS_NAME),
      def('zeta_runner', 'deferred', 'pack:tasks'),
      def('kappa_fetcher', 'deferred', 'mcp:github'),
      def('omega_lookup', 'deferred', 'host'),
      def('delta_direct', 'direct', 'host'),
    );
    const deferredPending = ['zeta_runner', 'kappa_fetcher', 'omega_lookup'];
    const text = formatDeferredSummary(deferredPending, registry);
    expect(text).toContain(`Deferred tools: ${deferredPending.length} not loaded in this run`);
    for (const name of [...registry.keys()].filter((n) => n !== LOAD_TOOLS_NAME)) {
      expect(text).not.toContain(name);
    }
    expect(text).toContain(LOAD_TOOLS_NAME);
  });

  test('breaks the count down by registry source with a host fallback', () => {
    const registry = registryOf(
      def('d_pack_a', 'deferred', 'pack:threads'),
      def('d_pack_b', 'deferred', 'pack:threads'),
      def('d_mcp_x', 'deferred', 'mcp:github'),
      def('d_plain_y', 'deferred'),
    );
    const text = formatDeferredSummary(
      ['d_pack_a', 'd_pack_b', 'd_mcp_x', 'd_plain_y', 'd_ghost_z'],
      registry,
    );
    expect(text).toContain('Deferred tools: 5 not loaded in this run');
    expect(text).toContain('By source: host 2, pack:threads 2, mcp:github 1');
    expect(text).toContain('List: load_tools() (compact rows, paginated).');
    expect(text).toContain('Load: load_tools({ names: ["exact"] }) or names: ["group:<alias>"].');
    expect(formatDeferredSummary(['d_ghost_z', 'd_pack_b', 'd_mcp_x'], registry)).toBe(
      formatDeferredSummary(['d_mcp_x', 'd_ghost_z', 'd_pack_b'], registry),
    );
  });

  test('empty deferred set renders no note', () => {
    expect(formatDeferredSummary([], registryOf(def('a')))).toBe('');
  });
});
