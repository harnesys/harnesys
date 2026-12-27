import { describe, expect, test } from 'bun:test';
import { graphErrorCount, graphIssues } from './agent-graph-issues.ts';

describe('graphIssues', () => {
  test('a valid default graph has no errors', () => {
    expect(
      graphErrorCount({
        nodes: {
          start: { type: 'core:start' },
          end: { type: 'core:end' },
        },
        edges: [{ from: 'start', to: 'end' }],
      }),
    ).toBe(0);
  });

  test('counts structural errors and ignores dynamic spawn/map warnings', () => {
    const invalid = {
      nodes: {
        start: { type: 'core:start' as const },
        spawn: { type: 'control:spawn' as const, calls: '$state.spawns' },
      },
      edges: [{ from: 'start', to: 'spawn' }],
    };
    expect(graphErrorCount(invalid)).toBeGreaterThan(0);
    const codes = graphIssues(invalid).map((issue) => issue.code);
    expect(codes).not.toContain('spawn_targets_dynamic');
    expect(codes).toContain('end_count');
  });
});
