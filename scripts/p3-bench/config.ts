import { APPEND_P95_LIMIT_MS } from '../p2-bench/config.ts';

export {
  AGENT_CHOICES,
  AGENT_SEED_STRIDE,
  APPEND_P95_LIMIT_MS,
  BATCH,
  CHILD_ROWS,
  DONE_CLAIMS,
  JITTER_MS,
  JITTER_SEED,
  LIST_ROWS,
  LOOP_P99_LIMIT_MS,
  OPEN_CLAIMS,
  READ_INTERVAL_MS,
  READ_OVERHEAD_LIMIT_PERCENT,
  RSS_INTERVAL_MS,
  STALE_UPDATED_AGE_MS,
  TICK_BASE_MS,
} from '../p2-bench/config.ts';

export const ORG_ID = 'org-p3-bench';
export const PROFILE = 'postgres-persistence-path';
export const PATH_INTERVAL_MS = 100;
export const POOL_INTERVAL_MS = 5_000;
export const POSTGRES_POOL_MAX = 10;
export const APPEND_P95_LIMIT_SCALE_MS = 20;
export const P25_READ_P95_BASELINE_MS = 0.78;
export const ADMIN_APPLICATION_NAME = 'harnesys-p3-bench-admin';
export const RAW_APPLICATION_NAME = 'harnesys-p3-bench-raw';

export function appendP95LimitMs(agents: number): number {
  return agents === 10 ? APPEND_P95_LIMIT_MS : APPEND_P95_LIMIT_SCALE_MS;
}
