import { expect, test } from 'bun:test';
import { bwrapArgv } from './bwrap.ts';

test('hardening flags and seccomp fd wiring are present', () => {
  const argv = bwrapArgv({
    writePaths: ['/data', '/tmp'],
    network: 'deny',
    seccompFd: 3,
  });
  for (const flag of [
    '--die-with-parent',
    '--new-session',
    '--unshare-user',
    '--unshare-pid',
    '--unshare-net',
    '--unshare-ipc',
    '--disable-userns',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
  ]) {
    expect(argv).toContain(flag);
  }
  expect(argv.join(' ')).toContain('--cap-drop ALL');
  expect(argv.join(' ')).toContain('--ro-bind / /');
  expect(argv.join(' ')).toContain('--seccomp 3');
  expect(argv.join(' ')).toContain('--bind-try /data /data');
});

test('network allow omits unshare-net', () => {
  const argv = bwrapArgv({ writePaths: ['/data'], network: 'allow' });
  expect(argv).not.toContain('--unshare-net');
});
