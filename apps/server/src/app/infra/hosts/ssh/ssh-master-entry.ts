import type { HostConnectionStatus, SshTransport } from '@harnesys/contracts';
import type { SshMasterInfo } from '../../../domain/host/ssh-master.port.ts';
import {
  masterExecPrefix,
  type SshDestination,
  sshDestination,
  toSshDestination,
} from './ssh-argv.ts';

export const BACKOFF_MIN_MS = 1_000;
export const BACKOFF_MAX_MS = 30_000;
export const MASTER_TIMEOUT_MS = 20_000;

export interface MasterEntry {
  key: string;
  orgId: string;
  connectionId: string;
  info: SshMasterInfo;
  destination: SshDestination;
  status: HostConnectionStatus;
  inflight: Promise<SshMasterInfo> | null;
  supervisor: ReturnType<typeof setInterval> | null;
  repair: ReturnType<typeof setTimeout> | null;
  backoffMs: number;
  desiredUp: boolean;
  tunnel: boolean;
}

export function controlHash(orgId: string, connectionId: string): string {
  return new Bun.CryptoHasher('sha256')
    .update(`${orgId}:${connectionId}`)
    .digest('hex')
    .slice(0, 12);
}

export function connectedStatus(): HostConnectionStatus {
  return { state: 'connected', checkedAt: new Date().toISOString() };
}

export function createMasterEntry(input: {
  orgId: string;
  connectionId: string;
  controlPath: string;
  transport: SshTransport;
}): MasterEntry {
  const destination = toSshDestination(input.transport);
  return {
    key: `${input.orgId}:${input.connectionId}`,
    orgId: input.orgId,
    connectionId: input.connectionId,
    info: {
      controlPath: input.controlPath,
      destination: sshDestination(destination),
      port: input.transport.port,
      args: masterExecPrefix(input.controlPath, destination),
    },
    destination,
    status: { state: 'idle' },
    inflight: null,
    supervisor: null,
    repair: null,
    backoffMs: BACKOFF_MIN_MS,
    desiredUp: false,
    tunnel: false,
  };
}
