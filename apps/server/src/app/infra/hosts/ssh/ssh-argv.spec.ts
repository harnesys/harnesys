import { describe, expect, test } from 'bun:test';
import {
  credentialArgs,
  masterArgs,
  masterControlArgs,
  masterExecPrefix,
  masterScriptArgs,
  type SshDestination,
  toSshDestination,
} from './ssh-argv.ts';

const destination: SshDestination = {
  host: 'box.example.com',
  port: 2222,
  username: 'deploy',
  proxyJump: 'jump.example.com',
  keepAliveSec: 15,
};

const base = {
  controlPath: '/tmp/run/ssh/ctl.sock',
  knownHostsPath: '/tmp/run/ssh/known_hosts/conn',
  destination,
};

describe('credentialArgs', () => {
  test('agent uses batch mode only', () => {
    expect(credentialArgs({ method: 'agent' })).toEqual(['-o', 'BatchMode=yes']);
  });

  test('key pins the identity file', () => {
    const args = credentialArgs({ method: 'key', keyPath: '/tmp/key' });
    expect(args).toContain('-i');
    expect(args[args.indexOf('-i') + 1]).toBe('/tmp/key');
    expect(args).toContain('IdentitiesOnly=yes');
    expect(args).toContain('BatchMode=yes');
  });

  test('key with passphrase enables askpass with publickey-only auth', () => {
    const args = credentialArgs({
      method: 'key',
      keyPath: '/tmp/key',
      askpassPath: '/tmp/askpass.sh',
    });
    expect(args).toContain('-i');
    expect(args[args.indexOf('-i') + 1]).toBe('/tmp/key');
    expect(args).toContain('IdentitiesOnly=yes');
    expect(args).toContain('BatchMode=no');
    expect(args).toContain('PreferredAuthentications=publickey');
    expect(args).toContain('PasswordAuthentication=no');
    expect(args).toContain('KbdInteractiveAuthentication=no');
  });

  test('password disables pubkey, batch mode and retries', () => {
    const args = credentialArgs({ method: 'password', askpassPath: '/tmp/askpass.sh' });
    expect(args).toContain('BatchMode=no');
    expect(args).toContain('PreferredAuthentications=password');
    expect(args).toContain('PubkeyAuthentication=no');
    expect(args).toContain('NumberOfPasswordPrompts=1');
    expect(args).not.toContain('IdentitiesOnly=yes');
  });
});

describe('masterArgs', () => {
  test('keeps one option order and ends with the destination', () => {
    const argv = masterArgs({ ...base, auth: { method: 'key', keyPath: '/tmp/key' } });
    expect(argv.slice(0, 4)).toEqual(['ssh', '-MNf', '-S', base.controlPath]);
    expect(argv).toContain('StrictHostKeyChecking=yes');
    expect(argv).toContain(`UserKnownHostsFile=${base.knownHostsPath}`);
    expect(argv).toContain('GlobalKnownHostsFile=/dev/null');
    expect(argv).toContain('ConnectTimeout=10');
    expect(argv).toContain('ServerAliveInterval=15');
    expect(argv).toContain('ServerAliveCountMax=3');
    expect(argv).toContain('ControlPersist=600');
    expect(argv[argv.indexOf('-J') + 1]).toBe('jump.example.com');
    expect(argv[argv.indexOf('-p') + 1]).toBe('2222');
    expect(argv.at(-1)).toBe('deploy@box.example.com');
  });

  test('tunnel mode forwards the relay and exits on failure', () => {
    const argv = masterArgs({
      ...base,
      auth: { method: 'agent' },
      tunnel: { tunnelPort: 25100, relayPort: 47474 },
    });
    expect(argv).toContain('ControlPersist=yes');
    expect(argv).not.toContain('ControlPersist=600');
    expect(argv).toContain('ExitOnForwardFailure=yes');
    expect(argv[argv.indexOf('-R') + 1]).toBe('127.0.0.1:25100:127.0.0.1:47474');
  });

  test('password master carries no identity file', () => {
    const argv = masterArgs({
      ...base,
      auth: { method: 'password', askpassPath: '/tmp/askpass.sh' },
    });
    expect(argv).not.toContain('-i');
    expect(argv).not.toContain('IdentitiesOnly=yes');
  });
});

describe('master control and exec argv', () => {
  test('control commands include -- and the destination', () => {
    expect(masterControlArgs(base.controlPath, destination, 'check')).toEqual([
      'ssh',
      '-S',
      base.controlPath,
      '-O',
      'check',
      '-p',
      '2222',
      '--',
      'deploy@box.example.com',
    ]);
    expect(masterControlArgs(base.controlPath, destination, 'exit')).toContain('exit');
  });

  test('masterExecPrefix prevents fallback connections with strict child safety options', () => {
    const argv = masterExecPrefix(base.controlPath, destination);
    expect(argv).toEqual([
      'ssh',
      '-S',
      base.controlPath,
      '-o',
      'ControlMaster=no',
      '-o',
      'ControlPersist=no',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      'UserKnownHostsFile=/dev/null',
      '-p',
      '2222',
      '--',
      'deploy@box.example.com',
    ]);
  });

  test('script executes through the master stdin with child safety options', () => {
    const argv = masterScriptArgs(base.controlPath, destination);
    expect(argv.slice(0, 3)).toEqual(['ssh', '-S', base.controlPath]);
    expect(argv).toContain('ControlMaster=no');
    expect(argv).toContain('ControlPersist=no');
    expect(argv).toContain('BatchMode=yes');
    expect(argv).toContain('StrictHostKeyChecking=yes');
    expect(argv).toContain('UserKnownHostsFile=/dev/null');
    expect(argv[argv.indexOf('-p') + 1]).toBe('2222');
    expect(argv.at(-4)).toBe('--');
    expect(argv.at(-3)).toBe('deploy@box.example.com');
    expect(argv.at(-2)).toBe('/bin/sh');
    expect(argv.at(-1)).toBe('-s');
  });

  test('transport maps to a destination with defaults', () => {
    expect(
      toSshDestination({
        kind: 'ssh',
        host: 'h',
        port: 22,
        username: 'u',
        auth: { method: 'agent' },
        keepAliveSec: 0,
      }),
    ).toEqual({ host: 'h', port: 22, username: 'u', proxyJump: undefined, keepAliveSec: 0 });
  });
});
