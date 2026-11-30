import type { HostTransport, SshErrorCode, SshTransport } from '@harnesys/contracts';
import { HostConnectionException } from '../../../domain/host/host.error.ts';
import { classifySshError, sanitizeSshText } from '../../../domain/host/ssh-error.ts';
import type { SshProcessResult } from './ssh-process.ts';

export const UNSUPPORTED_TRANSPORT_MESSAGE = 'Unsupported host transport.';

export function sshTransport(transport: HostTransport): SshTransport {
  if (transport.kind !== 'ssh') {
    throw new HostConnectionException('UNKNOWN', UNSUPPORTED_TRANSPORT_MESSAGE);
  }
  return transport;
}

export function failureFor(
  transport: SshTransport,
  result: SshProcessResult,
): HostConnectionException {
  const code = classifySshError(result.stderr, result.code);
  return new HostConnectionException(code, failureMessage(code, transport, result.stderr));
}

export function toFailure(error: unknown, transport: SshTransport): HostConnectionException {
  if (error instanceof HostConnectionException) {
    return error;
  }
  return new HostConnectionException(
    'UNKNOWN',
    failureMessage('UNKNOWN', transport, String(error)),
  );
}

export function failureMessage(
  code: SshErrorCode,
  transport: SshTransport,
  stderr: string,
): string {
  const target = `${transport.username}@${transport.host}:${transport.port}`;
  switch (code) {
    case 'AUTH_FAILED':
      return `Authentication failed for ${target}. Check the credentials in Vault.`;
    case 'HOST_KEY_UNTRUSTED':
      return `The host key for ${transport.host} is not trusted. Trust the host key in Hosts.`;
    case 'HOST_KEY_CHANGED':
      return `The host key for ${transport.host} has changed. Verify the new fingerprint in Hosts.`;
    case 'PASSPHRASE_WRONG':
      return 'The private key passphrase is incorrect.';
    case 'KEY_INVALID':
      return `The private key for ${target} is invalid or unreadable.`;
    case 'SECRET_MISSING':
      return 'A Vault secret is missing. Open Vault to add it.';
    case 'TIMEOUT':
      return `${target} did not answer within the SSH timeout.`;
    case 'UNREACHABLE':
      return `Cannot reach ${target}.`;
    case 'TUNNEL_PORT_BUSY':
      return `The tunnel port is already in use on ${transport.host}.`;
    case 'SSH_BINARY_MISSING':
      return 'The ssh client is not installed on this machine.';
    case 'SFTP_UNAVAILABLE':
      return `The SFTP subsystem is unavailable on ${transport.host}.`;
    default: {
      const detail = sanitizeSshText(stderr.trim());
      return detail === ''
        ? `SSH connection to ${target} failed.`
        : `SSH connection to ${target} failed: ${detail}`;
    }
  }
}
