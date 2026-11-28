import { describe, expect, test } from 'bun:test';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Logger } from '../ports/logger.ts';
import { compile, compileOrThrow } from './compile.ts';

function agentWithSpawnNode(node: Record<string, unknown>): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: {},
    state: { initial: { spawns: [] } },
    graph: {
      nodes: {
        start: { type: 'core:start' },
        spawn: { type: 'control:spawn', calls: '$state.spawns', ...node },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'spawn' },
        { from: 'spawn', to: 'end' },
      ],
    },
  };
}

function collectingLogger(): { logger: Logger; warnings: string[] } {
  const warnings: string[] = [];
  return {
    warnings,
    logger: {
      warn: (message: string) => {
        warnings.push(message);
      },
      info: () => {},
      error: () => {},
      debug: () => {},
    },
  };
}

describe('spawn node normalization', () => {
  test('strips deprecated spawn fields and emits a visible diagnostic', () => {
    const def = agentWithSpawnNode({
      concurrency: 'parallel',
      barrier: { policy: 'all' },
      maxConcurrency: 2,
      timeoutMs: 5000,
      onTimeout: 'partial',
    });
    const { plan, diagnostics } = compile(def);
    const spawn = (plan.nodes.spawn ?? {}) as Record<string, unknown>;
    expect(Object.keys(spawn).sort()).toEqual(['calls', 'type']);
    const stripped = diagnostics.filter((d) => d.code === 'spawn_deprecated_field');
    expect(stripped).toHaveLength(1);
    expect(stripped[0]?.severity).toBe('warning');
    expect(stripped[0]?.message).toContain('barrier');
    expect(stripped[0]?.message).toContain('concurrency');
    expect(stripped[0]?.message).toContain('maxConcurrency');
    expect(stripped[0]?.message).toContain('timeoutMs');
    expect(stripped[0]?.message).toContain('onTimeout');
  });

  test('an old graph with removed-field violations still compiles without errors', () => {
    const def = agentWithSpawnNode({ onTimeout: 'fail' });
    const { diagnostics } = compile(def);
    expect(diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  test('new-shape spawn nodes compile without normalization diagnostics', () => {
    const def = agentWithSpawnNode({});
    const { plan, diagnostics } = compile(def);
    expect(diagnostics.filter((d) => d.code === 'spawn_deprecated_field')).toHaveLength(0);
    expect(plan.nodes.spawn).toEqual({ type: 'control:spawn', calls: '$state.spawns' });
  });

  test('compileOrThrow keeps the agent loadable and reports the strip to the logger', () => {
    const def = agentWithSpawnNode({ concurrency: 'sequential', maxConcurrency: 0 });
    const { logger, warnings } = collectingLogger();
    const plan = compileOrThrow(def, logger);
    expect(Object.keys((plan.nodes.spawn ?? {}) as Record<string, unknown>)).toEqual([
      'type',
      'calls',
    ]);
    expect(warnings.some((w) => w.includes('spawn_deprecated_field'))).toBe(true);
  });

  test('normalization does not mutate the original definition', () => {
    const def = agentWithSpawnNode({ concurrency: 'parallel' });
    compile(def);
    expect(
      (
        def.graph.nodes.spawn as {
          concurrency?: unknown;
        }
      ).concurrency,
    ).toBe('parallel');
  });
});
