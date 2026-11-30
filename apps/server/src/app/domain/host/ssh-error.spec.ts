import { describe, expect, it } from 'bun:test';
import type { SshErrorCode } from '@harnesys/contracts';
import { classifySshError, sanitizeSshText } from './ssh-error.ts';

interface SshErrorFixture {
  name: string;
  stderr: string;
  exitCode: number | null;
  expected: SshErrorCode;
}

const FIXTURES: readonly SshErrorFixture[] = [
  {
    name: 'host key changed banner',
    stderr: [
      '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@',
      'WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!',
      'Host key for 10.0.0.5 has changed and you have requested strict checking.',
    ].join('\n'),
    exitCode: 255,
    expected: 'HOST_KEY_CHANGED',
  },
  {
    name: 'untrusted host key',
    stderr:
      'No ED25519 host key is known for [127.0.0.1]:2299 and you have requested strict checking.\nHost key verification failed.',
    exitCode: 255,
    expected: 'HOST_KEY_UNTRUSTED',
  },
  {
    name: 'public key denied',
    stderr: 'deploy@example.com: Permission denied (publickey).',
    exitCode: 255,
    expected: 'AUTH_FAILED',
  },
  {
    name: 'too many auth failures',
    stderr: 'Received disconnect from 10.0.0.5 port 22:2: Too many authentication failures',
    exitCode: 255,
    expected: 'AUTH_FAILED',
  },
  {
    name: 'wrong passphrase',
    stderr:
      'Load key "/Users/dev/.ssh/id_ed25519": incorrect passphrase supplied to decrypt private key',
    exitCode: 255,
    expected: 'PASSPHRASE_WRONG',
  },
  {
    name: 'invalid key file',
    stderr: 'Load key "/Users/dev/.ssh/id_ed25519": invalid format',
    exitCode: 255,
    expected: 'KEY_INVALID',
  },
  {
    name: 'connection timed out',
    stderr: 'ssh: connect to host example.com port 22: Operation timed out',
    exitCode: 255,
    expected: 'TIMEOUT',
  },
  {
    name: 'unresolvable host',
    stderr: 'ssh: Could not resolve hostname nope.invalid: Name or service not known',
    exitCode: 255,
    expected: 'UNREACHABLE',
  },
  {
    name: 'connection refused',
    stderr: 'ssh: connect to host 127.0.0.1 port 2299: Connection refused',
    exitCode: 255,
    expected: 'UNREACHABLE',
  },
  {
    name: 'sftp subsystem missing',
    stderr: 'subsystem request failed on channel 0',
    exitCode: 255,
    expected: 'SFTP_UNAVAILABLE',
  },
  {
    name: 'tunnel port busy',
    stderr: 'Warning: remote port forwarding failed for listen port 47474',
    exitCode: 255,
    expected: 'TUNNEL_PORT_BUSY',
  },
  {
    name: 'missing ssh binary via command not found',
    stderr: 'sh: line 1: ssh: command not found',
    exitCode: 127,
    expected: 'SSH_BINARY_MISSING',
  },
  {
    name: 'missing ssh binary via exit code',
    stderr: '',
    exitCode: 127,
    expected: 'SSH_BINARY_MISSING',
  },
  {
    name: 'unknown failure',
    stderr: 'Control socket connect(/tmp/x.sock): No such file or directory',
    exitCode: 255,
    expected: 'UNKNOWN',
  },
  {
    name: 'changed key beats key format noise',
    stderr:
      'WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!\nLoad key "/Users/dev/.ssh/id_ed25519": invalid format',
    exitCode: 255,
    expected: 'HOST_KEY_CHANGED',
  },
  {
    name: 'auth beats tunnel noise',
    stderr:
      'Permission denied (publickey).\nWarning: remote port forwarding failed for listen port 47474',
    exitCode: 255,
    expected: 'AUTH_FAILED',
  },
];

describe('classifySshError', () => {
  for (const fixture of FIXTURES) {
    it(fixture.name, () => {
      expect(classifySshError(fixture.stderr, fixture.exitCode)).toBe(fixture.expected);
    });
  }
});

describe('sanitizeSshText', () => {
  it('redacts key paths', () => {
    const text = 'Load key "/Users/dev/.ssh/id_ed25519": Permission denied';
    expect(sanitizeSshText(text)).toBe('Load key "<path>": Permission denied');
  });

  it('redacts askpass paths and secret values', () => {
    const text = 'SSH_ASKPASS=/tmp/harnesys/run/ssh/askpass-abc password=hunter2';
    const sanitized = sanitizeSshText(text);
    expect(sanitized).not.toContain('askpass-abc');
    expect(sanitized).not.toContain('hunter2');
  });
});
