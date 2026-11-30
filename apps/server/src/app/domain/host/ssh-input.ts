import { HostDestinationInvalidException } from './host.error.ts';

export interface SafeSshDestination {
  host: string;
  username: string;
  port: number;
  proxyJump?: string;
}

export interface SshDestinationInput {
  host: string;
  username: string;
  port?: number;
  proxyJump?: string;
}

const HOST_PATTERN = /^[A-Za-z0-9]([A-Za-z0-9._:-]*[A-Za-z0-9])?$/;
const USER_PATTERN = /^[A-Za-z_][A-Za-z0-9._-]*$/;
const PROXY_ENTRY_PATTERN =
  /^[A-Za-z0-9]([A-Za-z0-9._:-]*[A-Za-z0-9])?(@[A-Za-z_][A-Za-z0-9._-]*)?(:[0-9]{1,5})?$/;

const MIN_PORT = 1;
const MAX_PORT = 65535;
const MAX_USERNAME = 64;

function assertHost(value: string, label: string): void {
  if (!HOST_PATTERN.test(value)) {
    throw new HostDestinationInvalidException(`${label} must be a hostname or IP address`);
  }
}

export function assertSafeSshHost(value: string): string {
  const host = value.trim();
  assertHost(host, 'host');
  return host;
}

export function assertSafeSshPort(value: number): number {
  if (!Number.isInteger(value) || value < MIN_PORT || value > MAX_PORT) {
    throw new HostDestinationInvalidException(
      `port must be an integer between ${MIN_PORT} and ${MAX_PORT}`,
    );
  }
  return value;
}

export function assertSafeSshDestination(input: SshDestinationInput): SafeSshDestination {
  const host = assertSafeSshHost(input.host);
  const username = input.username.trim();
  if (!USER_PATTERN.test(username) || username.length > MAX_USERNAME) {
    throw new HostDestinationInvalidException(
      'username must start with a letter or underscore and contain only letters, digits, dots, dashes and underscores',
    );
  }
  const port = assertSafeSshPort(input.port ?? 22);
  const proxyJump = input.proxyJump?.trim();
  if (proxyJump !== undefined && proxyJump !== '') {
    const entries = proxyJump.split(',').map((entry) => entry.trim());
    if (entries.some((entry) => !PROXY_ENTRY_PATTERN.test(entry))) {
      throw new HostDestinationInvalidException(
        'proxyJump must be a comma separated list of host, user@host or host:port entries',
      );
    }
    return { host, username, port, proxyJump: entries.join(',') };
  }
  return { host, username, port };
}
