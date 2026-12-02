import type { RunAttribution } from 'harnesys';

export interface PendingRunEvent {
  runId: string;
  leaseEpoch: number;
  seq: number;
  attribution?: RunAttribution;
  payloadJson: string;
  createdAt: string;
}

export abstract class PendingRunEventPort {
  abstract insert(orgId: string, event: PendingRunEvent): Promise<void>;
  abstract listPending(
    orgId: string,
    runId: string,
    leaseEpoch: number,
  ): Promise<PendingRunEvent[]>;
  abstract claimForDelivery(
    orgId: string,
    owner: string,
    nowIso: string,
    claimExpiresAt: string,
  ): Promise<PendingRunEvent[]>;
  abstract ackThrough(
    orgId: string,
    runId: string,
    leaseEpoch: number,
    lastSeq: number,
  ): Promise<number>;
  abstract listAllPending(orgId: string): Promise<PendingRunEvent[]>;
  abstract deleteRun(orgId: string, runId: string, leaseEpoch: number): Promise<void>;
}
