import type { HostConnectionStatus } from '@harnesys/contracts';

export interface SshMasterInfo {
  controlPath: string;
  destination: string;
  port: number;
  args: readonly string[];
}

export type HostMasterListener = (
  orgId: string,
  connectionId: string,
  status: HostConnectionStatus,
) => void;

export abstract class SshMasterPort {
  abstract ensure(orgId: string, connectionId: string): Promise<SshMasterInfo>;
  abstract status(orgId: string, connectionId: string): HostConnectionStatus;
  abstract close(orgId: string, connectionId: string): Promise<void>;
  abstract subscribe(listener: HostMasterListener): () => void;
}
