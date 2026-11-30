import type { HostKeyEntry } from '@harnesys/contracts';

export abstract class HostKeyTrustPort {
  abstract scan(host: string, port: number): Promise<HostKeyEntry[]>;
  abstract knownHostsPath(orgId: string, connectionId: string): Promise<string>;
}
