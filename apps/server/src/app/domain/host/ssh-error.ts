import type { SshErrorCode } from '@harnesys/contracts';

interface SshErrorSignal {
  code: SshErrorCode;
  patterns: readonly string[];
}

const SSH_ERROR_SIGNALS: readonly SshErrorSignal[] = [
  {
    code: 'HOST_KEY_CHANGED',
    patterns: [
      'remote host identification has changed',
      'host key has changed',
      'identification has changed',
    ],
  },
  {
    code: 'HOST_KEY_UNTRUSTED',
    patterns: [
      'host key verification failed',
      'no matching host key type found',
      'host key is known for',
      'no host key is known',
    ],
  },
  {
    code: 'AUTH_FAILED',
    patterns: [
      'permission denied (',
      'authentication failed',
      'too many authentication failures',
      'no supported authentication methods available',
    ],
  },
  {
    code: 'PASSPHRASE_WRONG',
    patterns: ['incorrect passphrase', 'bad passphrase', 'wrong passphrase'],
  },
  {
    code: 'KEY_INVALID',
    patterns: [
      'invalid format',
      'error in libcrypto',
      'error loading key',
      'load key',
      'invalid key',
      'bad permissions',
    ],
  },
  {
    code: 'TIMEOUT',
    patterns: ['operation timed out', 'connection timed out', 'timed out', 'timeout'],
  },
  {
    code: 'UNREACHABLE',
    patterns: [
      'could not resolve hostname',
      'name or service not known',
      'temporary failure in name resolution',
      'connection refused',
      'no route to host',
      'network is unreachable',
      'connection reset by peer',
      'connection closed by',
      'ssh: connect to host',
    ],
  },
  {
    code: 'SFTP_UNAVAILABLE',
    patterns: [
      'subsystem request failed',
      'failed to start the sftp subsystem',
      'unable to start sftp',
      'sftp subsystem unavailable',
    ],
  },
  {
    code: 'TUNNEL_PORT_BUSY',
    patterns: ['remote port forwarding failed', 'cannot listen to port', 'address already in use'],
  },
  {
    code: 'SSH_BINARY_MISSING',
    patterns: ['ssh: command not found', 'spawn ssh', 'enoent'],
  },
];

export function classifySshError(stderr: string, exitCode: number | null): SshErrorCode {
  const text = stderr.toLowerCase();
  for (const signal of SSH_ERROR_SIGNALS) {
    if (signal.patterns.some((pattern) => text.includes(pattern))) {
      return signal.code;
    }
  }
  if (exitCode === 127) {
    return 'SSH_BINARY_MISSING';
  }
  return 'UNKNOWN';
}

const SSH_PATH_PATTERN =
  /(?:~|\/)[^\s:'"]*(?:askpass|id_[A-Za-z0-9_]+|known_hosts|\.(?:pem|key|pub))[^\s:'"]*/gi;

const SECRET_VALUE_PATTERN = /((?:password|passphrase)\s*[:=]\s*)\S+/gi;

export function sanitizeSshText(text: string): string {
  return text.replace(SSH_PATH_PATTERN, '<path>').replace(SECRET_VALUE_PATTERN, '$1<redacted>');
}
