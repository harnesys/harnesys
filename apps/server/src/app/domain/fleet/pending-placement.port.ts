import type { PendingPlacement } from './pending-placement.ts';

export abstract class PendingPlacementPort {
  abstract upsert(row: PendingPlacement): Promise<PendingPlacement>;
  abstract findByRun(orgId: string, runId: string): Promise<PendingPlacement | null>;
  abstract listByOrg(orgId: string): Promise<PendingPlacement[]>;
  abstract listByProfile(orgId: string, profileId: string): Promise<PendingPlacement[]>;
  abstract claim(
    orgId: string,
    runId: string,
    owner: string,
    nowIso: string,
    claimExpiresAt: string,
  ): Promise<boolean>;
  abstract release(orgId: string, runId: string, owner: string): Promise<void>;
  abstract removeClaimed(orgId: string, runId: string, owner: string): Promise<boolean>;
  abstract remove(orgId: string, runId: string): Promise<void>;
  abstract updateReason(
    orgId: string,
    runId: string,
    input: {
      lastReason: string;
      attempt: number;
      configRevision: number;
      lastCandidatesJson: string;
    },
  ): Promise<void>;
}
