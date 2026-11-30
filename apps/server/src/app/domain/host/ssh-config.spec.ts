import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { parseSshConfig } from './ssh-config.ts';

const HOME = '/home/tester';
const CONFIG = [
  'Host prod',
  '  HostName 10.0.0.5',
  '  User deploy',
  '  Port 2222',
  '  IdentityFile ~/.ssh/prod_key',
  '  ProxyJump bastion',
  '',
  'Host *',
  '  User ignored',
  '',
  'Host bastion',
  'HostName=bastion.example.com',
  'User root',
  '',
  'Include extra',
].join('\n');

const INCLUDED = [
  'Host staged',
  '  HostName staged.example.com',
  '  Port 2200',
  'Include nested',
].join('\n');

function readFile(path: string): string | null {
  if (path === join(HOME, '.ssh', 'extra')) {
    return INCLUDED;
  }
  if (path === join(HOME, '.ssh', 'nested')) {
    return 'Host never\n  HostName never.example.com';
  }
  return null;
}

describe('parseSshConfig', () => {
  test('parses host blocks and expands identity files', () => {
    const hosts = parseSshConfig(CONFIG, { homeDir: HOME, readFile, followInclude: true });
    const prod = hosts.find((host) => host.alias === 'prod');
    expect(prod).toEqual({
      alias: 'prod',
      hostName: '10.0.0.5',
      port: 2222,
      username: 'deploy',
      identityFile: join(HOME, '.ssh', 'prod_key'),
      proxyJump: 'bastion',
    });
    const bastion = hosts.find((host) => host.alias === 'bastion');
    expect(bastion).toEqual({
      alias: 'bastion',
      hostName: 'bastion.example.com',
      username: 'root',
    });
  });

  test('skips wildcard blocks', () => {
    const hosts = parseSshConfig(CONFIG, { homeDir: HOME, readFile, followInclude: true });
    expect(hosts.some((host) => host.alias === '*')).toBe(false);
  });

  test('follows include one level only', () => {
    const hosts = parseSshConfig('Include extra', {
      homeDir: HOME,
      readFile,
      followInclude: true,
    });
    expect(hosts.map((host) => host.alias)).toEqual(['staged']);
  });

  test('does not follow includes when disabled', () => {
    const hosts = parseSshConfig('Include extra', {
      homeDir: HOME,
      readFile,
      followInclude: false,
    });
    expect(hosts).toEqual([]);
  });

  test('emits one entry per concrete alias in a block', () => {
    const content = ['Host alpha beta', '  HostName shared.example.com'].join('\n');
    const hosts = parseSshConfig(content, { homeDir: HOME });
    expect(hosts.map((host) => host.alias)).toEqual(['alpha', 'beta']);
    expect(hosts.map((host) => host.hostName)).toEqual([
      'shared.example.com',
      'shared.example.com',
    ]);
  });

  test('keeps the first definition of an alias', () => {
    const content = [
      'Host dup',
      '  HostName first.example.com',
      'Host dup',
      '  HostName second.example.com',
    ].join('\n');
    const hosts = parseSshConfig(content, { homeDir: HOME });
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.hostName).toBe('first.example.com');
  });

  test('ignores invalid ports, comments and match-only directives', () => {
    const content = [
      'Host broken',
      '  HostName broken.example.com',
      '  Port not-a-port',
      '  # comment',
      'Match host x',
      '  User nope',
      'Host good',
      '  HostName "good.example.com"',
    ].join('\n');
    const hosts = parseSshConfig(content, { homeDir: HOME });
    expect(hosts.map((host) => host.alias)).toEqual(['broken', 'good']);
    expect(hosts[0]?.port).toBeUndefined();
    expect(hosts[1]?.hostName).toBe('good.example.com');
  });
});
