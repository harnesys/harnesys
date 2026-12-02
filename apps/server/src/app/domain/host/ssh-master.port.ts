import type { HostConnectionStatus, HostKeyEntry, HostTransport } from '@harnesys/contracts';
import type { HostExecResult } from './host-exec.port.ts';

export interface SshMasterInfo {
  controlPath: string;
  destination: string;
  port: number;
  args: readonly string[];
}

export interface SshMasterProbeDraft {
  transport: HostTransport;
  hostKeys: HostKeyEntry[];
}

export type HostMasterListener = (
  orgId: string,
  connectionId: string,
  status: HostConnectionStatus,
) => void;

export abstract class SshMasterPort {
  abstract ensure(orgId: string, connectionId: string): Promise<SshMasterInfo>;
  abstract probe(
    orgId: string,
    draft: SshMasterProbeDraft,
    script: string,
    timeoutMs: number,
  ): Promise<HostExecResult>;
  abstract status(orgId: string, connectionId: string): Promise<HostConnectionStatus>;
  abstract close(orgId: string, connectionId: string): Promise<void>;
  abstract subscribe(listener: HostMasterListener): () => void;
}
