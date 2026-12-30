import { expect, test } from 'bun:test';
import { seatbeltProfile } from './seatbelt.ts';

test('agent profile allows exec and denies network by default', () => {
  const profile = seatbeltProfile({
    writePaths: ['/tmp/ws', '/tmp'],
    network: 'deny',
    allowExec: true,
  });
  expect(profile).toContain('(deny default)');
  expect(profile).toContain('(allow file-read*)');
  expect(profile).toContain('(allow process-exec)');
  expect(profile).toContain('(deny network*)');
  expect(profile).toContain('(subpath "/tmp/ws")');
});

test('addon profile restricts exec to bun and package root', () => {
  const profile = seatbeltProfile({
    writePaths: ['/data'],
    network: 'deny',
    allowExec: false,
    bunPath: '/usr/bin/bun',
    packageRoot: '/pkg',
  });
  expect(profile).toContain('(literal "/usr/bin/bun")');
  expect(profile).toContain('(subpath "/pkg")');
  expect(profile).not.toContain('(allow process-exec)\n');
});

test('network allow emits allow network*', () => {
  const profile = seatbeltProfile({
    writePaths: ['/tmp'],
    network: 'allow',
    allowExec: true,
  });
  expect(profile).toContain('(allow network*)');
  expect(profile).not.toContain('(deny network*)');
});
