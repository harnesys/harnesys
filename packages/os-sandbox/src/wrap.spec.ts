import { expect, test } from 'bun:test';
import { OsSandboxUnavailableError } from './errors.ts';
import { wrapOsSandbox } from './wrap.ts';

test('off policy returns the original command', () => {
  const wrapped = wrapOsSandbox({
    command: ['/bin/echo', 'hi'],
    cwd: '/tmp',
    env: { FOO: '1' },
    policy: { mode: 'off' },
    kind: 'agent',
  });
  expect(wrapped.argv).toEqual(['/bin/echo', 'hi']);
  expect(wrapped.env).toEqual({ FOO: '1' });
  expect(wrapped.mechanism).toBe('none');
});

test('os policy without backend and without fallback throws', () => {
  const backend = process.platform === 'linux' ? 'seatbelt' : 'bubblewrap';
  expect(() =>
    wrapOsSandbox({
      command: ['/bin/echo', 'hi'],
      cwd: '/tmp',
      env: {},
      policy: { mode: 'os', backend, allowFallback: false },
      kind: 'agent',
    }),
  ).toThrow(OsSandboxUnavailableError);
});

test('os policy with fallback returns a warning on unsupported backends', () => {
  const wrapped = wrapOsSandbox({
    command: ['/bin/echo', 'hi'],
    cwd: '/tmp',
    env: { FOO: '1' },
    policy: { mode: 'os', backend: 'bubblewrap', allowFallback: true },
    kind: 'agent',
  });
  if (process.platform === 'linux') {
    return;
  }
  expect(wrapped.mechanism).toBe('none');
  expect(wrapped.warning).toContain('sandbox_unavailable');
  expect(wrapped.argv).toEqual(['/bin/echo', 'hi']);
});
