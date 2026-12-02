import type { OrgExecutionSnapshot, SnapshotAckStatus } from '@harnesys/contracts';

export interface ReplicaApplyResult {
  status: SnapshotAckStatus;
  revision: number;
  reason?: string;
}

export abstract class OrgExecutionReplicaPort {
  abstract apply(orgId: string, snapshot: OrgExecutionSnapshot): Promise<ReplicaApplyResult>;
  abstract get(orgId: string): Promise<OrgExecutionSnapshot | null>;
  abstract acceptedRevision(orgId: string): Promise<number | null>;
  abstract isCompatible(orgId: string): Promise<boolean>;
  abstract isReadyForRevision(orgId: string, configRevision: number): Promise<boolean>;
}
