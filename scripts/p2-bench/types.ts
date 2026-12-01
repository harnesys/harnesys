import type { Percentiles, TargetCheck } from '../p0-bench-report.ts';
import type { SqliteRunLifecycleStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import type { ReadName } from './config.ts';

export interface BenchOptions {
  minutes: number;
  agents: number;
  out?: string;
}

export interface AgentContext {
  index: number;
  runId: string;
  epoch: number;
  rng: () => number;
}

export interface ReadTargets {
  getRun: string;
  activeThread: string;
  parentRun: string;
}

export interface ReadLatencies {
  kyselyMs: number[];
  rawMs: number[];
}

export type ReadLatencyMap = Record<ReadName, ReadLatencies>;

export interface BenchStats {
  appendLatenciesMs: number[];
  read: ReadLatencyMap;
  loopOvershootMs: number[];
  eventLoopDelay: Percentiles & { samples: number };
  rssBytes: number[];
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

export interface ReadDefinition {
  name: ReadName;
  sql: string;
  params: (targets: ReadTargets, now: number) => (string | number)[];
  kysely: (
    store: SqliteRunLifecycleStore,
    targets: ReadTargets,
    now: number,
  ) => Promise<unknown>;
}

export interface P2Params {
  minutes: number;
  agents: number;
  batch: number;
  readIntervalMs: number;
  seed: number;
  orgId: string;
  databasePath: string;
  profile: string;
}

export interface ReadOverhead {
  kyselyP95Ms: number;
  rawP95Ms: number;
  overheadPercent: number;
  limitPercent: number;
  flagged: boolean;
}

export interface ReadReport {
  all: { kysely: LatencySummary; raw: LatencySummary };
  byQuery: Record<ReadName, { kysely: LatencySummary; raw: LatencySummary }>;
  overhead: ReadOverhead;
}

export interface P2BenchReport {
  params: P2Params;
  durationMs: number;
  appends: LatencySummary;
  reads: ReadReport;
  loop: { eventDelay: LatencySummary; readOvershoot: LatencySummary };
  rejections: { total: number; byCode: Record<string, number> };
  rssBytes: { first: number; min: number; max: number; last: number; delta: number };
  throughput: {
    appends: number;
    eventsSent: number;
    eventsReturned: number;
    appendsPerSecond: number;
    eventsSentPerSecond: number;
  };
  storage: { rowsWritten: number; integrityCheck: string };
  targets: TargetCheck[];
  pass: boolean;
}
