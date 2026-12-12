import { describe, expect, test } from 'bun:test';
import { DEFAULT_PATH_BLOCKLIST, HARD_PATH_BLOCKLIST } from '../../constants.ts';
import { isPathBlocked, sensitivePathKind } from './path-blocklist.ts';

describe('isPathBlocked with DEFAULT_PATH_BLOCKLIST', () => {
  test.each([
    '/repo/.env',
    '/repo/.env.local',
    '/repo/.env.production',
    '/repo/.env.example',
    '/repo/sub/.env',
    '/repo/sub/.env.local',
    '/repo/.npmrc',
    '/repo/sub/.npmrc',
    '/repo/.netrc',
    '/repo/.git-credentials',
    '/home/u/.kube/config',
    '/home/u/.docker/config.json',
    '/repo/certs/server.p12',
    '/repo/certs/server.pfx',
    '/repo/.git',
    '/repo/node_modules/pkg/index.js',
  ])('blocks %s', (p) => {
    expect(isPathBlocked(p, DEFAULT_PATH_BLOCKLIST)).toBe(true);
  });

  test('does not block unrelated files', () => {
    expect(isPathBlocked('/repo/src/env.ts', DEFAULT_PATH_BLOCKLIST)).toBe(false);
    expect(isPathBlocked('/repo/environment.md', DEFAULT_PATH_BLOCKLIST)).toBe(false);
  });
});

describe('isPathBlocked with HARD_PATH_BLOCKLIST', () => {
  test('leaves secret files to approval instead of a hard block', () => {
    expect(isPathBlocked('/repo/.env', HARD_PATH_BLOCKLIST)).toBe(false);
    expect(isPathBlocked('/repo/.ssh/id_rsa', HARD_PATH_BLOCKLIST)).toBe(false);
  });

  test('still blocks vcs and build directories', () => {
    expect(isPathBlocked('/repo/.git/config', HARD_PATH_BLOCKLIST)).toBe(true);
    expect(isPathBlocked('/repo/node_modules/pkg/index.js', HARD_PATH_BLOCKLIST)).toBe(true);
  });
});

describe('sensitivePathKind', () => {
  test('classifies env files', () => {
    expect(sensitivePathKind('/repo/.env')).toBe('env');
    expect(sensitivePathKind('/repo/app/.env.local')).toBe('env');
  });

  test('classifies credential files', () => {
    expect(sensitivePathKind('/home/u/.ssh/id_rsa')).toBe('secret');
    expect(sensitivePathKind('/repo/certs/server.pem')).toBe('secret');
    expect(sensitivePathKind('/repo/.npmrc')).toBe('secret');
  });

  test('returns undefined for ordinary files', () => {
    expect(sensitivePathKind('/repo/src/env.ts')).toBeUndefined();
  });
});
