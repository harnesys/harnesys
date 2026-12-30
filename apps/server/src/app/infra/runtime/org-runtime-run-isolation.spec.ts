import { describe, expect, test } from 'bun:test';
import { osSandboxOf } from './org-runtime-run-isolation.ts';

describe('osSandboxOf', () => {
  test('inherits the profile when the agent has no override', () => {
    expect(
      osSandboxOf({
        isolation: { mode: 'host', sandboxPolicy: { mode: 'os', network: 'deny' } },
        agentConfig: {},
      }),
    ).toEqual({ mode: 'os', network: 'deny' });
  });

  test('agent off override wins over a sandboxed profile', () => {
    expect(
      osSandboxOf({
        isolation: { mode: 'host', sandboxPolicy: { mode: 'os' } },
        agentConfig: { sandboxPolicy: { mode: 'off' } },
      }),
    ).toEqual({ mode: 'off' });
  });

  test('container isolation ignores OS policy', () => {
    expect(
      osSandboxOf({
        isolation: { mode: 'container', image: 'node:22' },
        agentConfig: { sandboxPolicy: { mode: 'os' } },
      }),
    ).toEqual({ mode: 'off' });
  });
});
