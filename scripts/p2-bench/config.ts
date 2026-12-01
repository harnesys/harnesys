export const ORG_ID = 'org-p2-bench';
export const PROFILE = 'persistence-only-read-loop';
export const JITTER_SEED = 0x5eed;
export const AGENT_SEED_STRIDE = 7919;
export const TICK_BASE_MS = 200;
export const JITTER_MS = 40;
export const READ_INTERVAL_MS = 20;
export const RSS_INTERVAL_MS = 5_000;
export const BATCH = 8;
export const AGENT_CHOICES = [10, 50, 100] as const;
export const LIST_ROWS = 60;
export const CHILD_ROWS = 10;
export const OPEN_CLAIMS = 10;
export const DONE_CLAIMS = 10;
export const STALE_UPDATED_AGE_MS = 2 * 60 * 60 * 1000;
export const APPEND_P95_LIMIT_MS = 11.4;
export const LOOP_P99_LIMIT_MS = 10;
export const READ_OVERHEAD_LIMIT_PERCENT = 20;

export const READ_NAMES = [
  'get',
  'activeByThread',
  'childrenByParent',
  'listClaimable',
  'listDueTimers',
  'listWaitingAwait',
  'listStaleRunning',
] as const;

export type ReadName = (typeof READ_NAMES)[number];
