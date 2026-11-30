import { HostConnectionException } from '../../../domain/host/host.error.ts';
import type { HostConnectionRecord } from '../../../domain/host/host-connection-repository.port.ts';
import type { SshTunnelSpec } from './ssh-argv.ts';

const DEFAULT_RELAY_PORT = 47474;

export function masterRelayPort(listen: string): number {
  const match = /:(\d{1,5})$/.exec(listen);
  const port = match === null ? Number.NaN : Number.parseInt(match[1] ?? '', 10);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_RELAY_PORT;
}

export function masterTunnelFor(
  connection: HostConnectionRecord,
  relayPort: number,
): SshTunnelSpec | undefined {
  const fleet = connection.fleet;
  if (fleet === null || fleet.connectivity !== 'tunnel') {
    return undefined;
  }
  if (fleet.tunnelPort === undefined) {
    throw new HostConnectionException(
      'UNKNOWN',
      'Tunnel connectivity is configured without a tunnel port.',
    );
  }
  return { tunnelPort: fleet.tunnelPort, relayPort };
}
