import { expect, test } from 'bun:test';
import { isOsSandboxAvailable } from '@harnesys/os-sandbox';
import { spawnHostAgentPipes, wrapHostAgentCommand } from './os-sandbox-spawn.ts';

test('off policy returns the original command', () => {
  const wrapped = wrapHostAgentCommand({
    command: ['/bin/echo', 'hi'],
    cwd: '/tmp',
    env: { FOO: '1' },
    policy: { mode: 'off' },
  });
  expect(wrapped.argv).toEqual(['/bin/echo', 'hi']);
  expect(wrapped.env).toEqual({ FOO: '1' });
  expect(wrapped.mechanism).toBe('none');
  expect(wrapped.extraStdio).toEqual([]);
});

test('missing policy is unrestricted', () => {
  const wrapped = wrapHostAgentCommand({
    command: ['/bin/echo', 'hi'],
    cwd: '/tmp',
    env: {},
  });
  expect(wrapped.argv).toEqual(['/bin/echo', 'hi']);
  expect(wrapped.mechanism).toBe('none');
});

test('os policy wraps argv when a backend is available', () => {
  if (!isOsSandboxAvailable()) {
    return;
  }
  const wrapped = wrapHostAgentCommand({
    command: ['/bin/echo', 'hi'],
    cwd: '/tmp',
    env: {},
    policy: { mode: 'os' },
  });
  expect(wrapped.argv[0]).not.toBe('/bin/echo');
  expect(wrapped.argv).toContain('/bin/echo');
  expect(wrapped.mechanism).not.toBe('none');
});

test('os policy without backend throws unless allowFallback', () => {
  const backend = process.platform === 'linux' ? 'seatbelt' : 'bubblewrap';
  expect(() =>
    wrapHostAgentCommand({
      command: ['/bin/echo', 'hi'],
      cwd: '/tmp',
      env: {},
      policy: { mode: 'os', backend, allowFallback: false },
    }),
  ).toThrow(/sandbox_unavailable/);
  const wrapped = wrapHostAgentCommand({
    command: ['/bin/echo', 'hi'],
    cwd: '/tmp',
    env: {},
    policy: { mode: 'os', backend, allowFallback: true },
  });
  if (isOsSandboxAvailable(backend)) {
    return;
  }
  expect(wrapped.mechanism).toBe('none');
  expect(wrapped.warning).toContain('sandbox_unavailable');
  expect(wrapped.argv).toEqual(['/bin/echo', 'hi']);
});

test('spawnHostAgentPipes with off policy runs the original command', async () => {
  const proc = spawnHostAgentPipes({
    command: ['/bin/echo', 'hi'],
    cwd: process.cwd(),
    env: {},
    policy: { mode: 'off' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  expect(exitCode).toBe(0);
  expect(stdout.trim()).toBe('hi');
});
