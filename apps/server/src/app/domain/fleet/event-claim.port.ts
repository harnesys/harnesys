export interface EventClaimRecord {
  runId: string;
  nodeId: string;
  leaseEpoch: number;
  leaseUntil: string;
  token: string;
  doneAt: string | null;
}

export interface GrantEventClaimInput {
  orgId: string;
  runId: string;
  nodeId: string;
  leaseEpoch: number;
  leaseUntil: string;
  token: string;
}

export abstract class EventClaimPort {
  abstract grant(input: GrantEventClaimInput): Promise<EventClaimRecord | null>;
  abstract findByRun(orgId: string, runId: string): Promise<EventClaimRecord | null>;
  abstract findActiveByNode(
    orgId: string,
    nodeId: string,
    nowIso: string,
  ): Promise<EventClaimRecord[]>;
  abstract findExpired(orgId: string, nowIso: string): Promise<EventClaimRecord[]>;
  abstract countActiveByNode(orgId: string, nodeId: string, nowIso: string): Promise<number>;
  abstract renew(input: {
    orgId: string;
    runId: string;
    nodeId: string;
    leaseEpoch: number;
    leaseUntil: string;
  }): Promise<boolean>;
  abstract markDone(orgId: string, runId: string, nodeId: string, doneAt: string): Promise<boolean>;
  abstract releaseExpired(orgId: string, nowIso: string): Promise<number>;
}
