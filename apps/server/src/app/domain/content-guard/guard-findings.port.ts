import type {
  GuardAction,
  GuardFinding,
  GuardFindingHit,
  GuardFindingsCounts,
  GuardRelease,
  GuardSeam,
  GuardSkipReason,
  GuardVerdictLabel,
} from '@harnesys/contracts';

export interface GuardFindingInput {
  id: string;
  orgId: string;
  seam: GuardSeam;
  action: 'pass' | 'tag' | 'quarantine' | 'block' | 'skipped';
  plannedAction?: GuardAction;
  dryRun: boolean;
  released: boolean;
  agentId?: string;
  threadId?: string;
  runId?: string;
  tool?: string;
  origin?: string;
  label?: GuardVerdictLabel;
  score?: number;
  skipped?: GuardSkipReason;
  signals: readonly string[];
  hits: readonly GuardFindingHit[];
  line?: number;
  excerpt?: string;
  contentHash: string;
  usageId?: string;
  model?: string;
  modelId?: string;
  rubricHash?: string;
  retentionDays: number;
  releaseDays: number;
}

export interface GuardFindingsFilter {
  seam?: GuardSeam;
  action?: 'pass' | 'tag' | 'quarantine' | 'block' | 'skipped';
  label?: GuardVerdictLabel;
  limit: number;
}

export interface GuardFindingsPage {
  findings: GuardFinding[];
  counts: GuardFindingsCounts;
}

export abstract class GuardFindingsPort {
  abstract record(input: GuardFindingInput): Promise<void>;
  abstract list(orgId: string, filter: GuardFindingsFilter): Promise<GuardFindingsPage>;
  abstract counts(orgId: string): Promise<GuardFindingsCounts>;
  abstract clear(orgId: string): Promise<number>;
  abstract isReleased(orgId: string, contentHash: string, activeSince: string): Promise<boolean>;
  abstract listReleases(orgId: string, activeSince: string): Promise<GuardRelease[]>;
  abstract revokeRelease(orgId: string, contentHash: string): Promise<boolean>;
  abstract release(
    orgId: string,
    findingId: string,
    releasedBy?: string,
  ): Promise<GuardFinding | undefined>;
  abstract revoke(orgId: string, findingId: string): Promise<GuardFinding | undefined>;
}
