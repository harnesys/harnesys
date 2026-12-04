import type { Percentiles, TargetCheck } from '../p0-bench-report.ts';
import type { EventClaimAdapter } from '../../apps/server/src/app/infra/org-sqlite/event-claim.adapter.ts';
import type { PersistenceProvider } from '../../apps/server/src/app/infra/persistence/persistence-provider.ts';
import type { SqliteRunLifecycleStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';

export interface ReadTargets {
  getRun: string;
  activeThread: string;
  parentRun: string;
  queueThread: string;
  queueAgent: string;
  claimNode: string;
  claimRun: string;
}

export type ReadGroup = 'lifecycle' | 'path';

export type ReadName =
  | 'get'
  | 'activeByThread'
  | 'childrenByParent'
  | 'listClaimable'
  | 'listDueTimers'
  | 'listWaitingAwait'
  | 'listStaleRunning'
  | 'claimActiveByNode'
  | 'claimExpired'
  | 'claimByRun'
  | 'queueUndelivered'
  | 'queueLatestDelivered'
  | 'queueThreadIds';

export interface ReadContext {
  orgId: string;
  lifecycle: SqliteRunLifecycleStore;
  claims: EventClaimAdapter;
  persistence: PersistenceProvider;
  targets: ReadTargets;
}

export interface ReadDefinition {
  name: ReadName;
  group: ReadGroup;
  sql: string;
  params: (targets: ReadTargets, now: number, orgId: string) => unknown[];
  real: (context: ReadContext, now: number) => Promise<unknown>;
}

export interface ReadLatencies {
  realMs: number[];
  rawMs: number[];
}

export type ReadLatencyMap = Record<ReadName, ReadLatencies>;

export interface PoolSample {
  total: number;
  active: number;
  idle: number;
  lockWait: number;
}

export interface BenchStats {
  appendLatenciesMs: number[];
  inFlightAppends: number;
  peakAppendsInFlight: number;
  read: ReadLatencyMap;
  loopOvershootMs: number[];
  pathOvershootMs: number[];
  eventLoopDelay: Percentiles & { samples: number };
  rssBytes: number[];
  poolSamples: PoolSample[];
  poolErrors: string[];
  rejections: Map<string, number>;
  rejected: number;
  appends: number;
  eventsSent: number;
  eventsReturned: number;
  firstUnexpected?: unknown;
}

export interface LatencySummary extends Percentiles {
  count: number;
}

export interface ReadReport {
  all: { real: LatencySummary; raw: LatencySummary };
  byQuery: Partial<Record<ReadName, { real: LatencySummary; raw: LatencySummary }>>;
  overhead: {
    realP95Ms: number;
    rawP95Ms: number;
    overheadPercent: number;
    limitPercent: number;
    flagged: boolean;
  };
}

export interface PoolSummary {
  max: number;
  samples: number;
  errors: number;
  totalMax: number;
  activeMax: number;
  idleMax: number;
  lockWaitMax: number;
}

export interface IntegrityCounts {
  threads: number;
  runs: number;
  runEvents: number;
  agentRunEvents: number;
  claims: number;
  queue: number;
  threadMembers: number;
  threadReadStates: number;
}

export interface MigrationSummary {
  ledger: string;
  applied: number;
  latest: string;
}

export interface IntegritySummary {
  counts: IntegrityCounts;
  seqGaps: number;
  runCounterMismatches: number;
  threadCounterMismatches: number;
  fkViolations: number;
  duplicateSeqs: number;
  constraints: number;
  indexes: number;
  migrations: MigrationSummary[];
  pass: boolean;
}

export interface ClaimProbeSummary {
  runs: number;
  owners: number;
  renewWinners: number;
  renewLosers: number;
  markDoneWinners: number;
  failures: number;
}

export interface QueueProbeSummary {
  plainPairs: number;
  plainDuplicates: number;
  plainRows: number;
  threadPairs: number;
  threadDuplicates: number;
  threadEvents: number;
  threadSeqAdvanced: number;
  failures: number;
}

export interface ProbeSummary {
  durationMs: number;
  claims: ClaimProbeSummary;
  queue: QueueProbeSummary;
  errors: string[];
  pass: boolean;
}

export interface P3Params {
  minutes: number;
  agents: number;
  batch: number;
  readIntervalMs: number;
  pathIntervalMs: number;
  seed: number;
  orgId: string;
  database: string;
  profile: string;
  poolMax: number;
}

export interface P3BenchReport {
  params: P3Params;
  durationMs: number;
  appends: LatencySummary;
  peakAppendsInFlight: number;
  reads: {
    lifecycle: ReadReport;
    path: ReadReport;
    all: ReadReport;
  };
  loop: {
    eventDelay: LatencySummary & { samples: number };
    readOvershoot: LatencySummary;
    pathOvershoot: LatencySummary;
  };
  rejections: { total: number; byCode: Record<string, number> };
  rssBytes: { first: number; min: number; max: number; last: number; delta: number };
  throughput: {
    appends: number;
    eventsSent: number;
    eventsReturned: number;
    appendsPerSecond: number;
    eventsSentPerSecond: number;
  };
  fidelity: { sent: number; returned: number; rows: number; pass: boolean };
  integrity: IntegritySummary;
  pool: PoolSummary;
  probe: ProbeSummary;
  databaseDropped: boolean;
  targets: TargetCheck[];
  pass: boolean;
}
