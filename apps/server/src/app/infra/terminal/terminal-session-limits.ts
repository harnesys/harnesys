import type { ProcessJobRegistry } from 'harnesys';
import { TerminalLimitExceededException } from '../../domain/terminal/terminal.error.ts';

export const DEFAULT_MAX_RUNNING_PTYS_PER_ORG = 32;
export const DEFAULT_MAX_RUNNING_PTYS_GLOBAL = 128;
export const DEFAULT_TERMINAL_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const IDLE_REAPER_MAX_INTERVAL_MS = 60_000;
const IDLE_REAPER_MIN_INTERVAL_MS = 1_000;

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export class TerminalSessionLifecycle {
  private readonly subscriberCount = new Map<string, number>();
  private readonly lastActivityAt = new Map<string, number>();
  private readonly maxRunningPerOrg: number;
  private readonly maxRunningGlobal: number;
  private readonly idleTimeoutMs: number;
  private idleReaperTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly jobs: ProcessJobRegistry,
    private readonly trackedSessionIds: () => Iterable<string>,
    private readonly onReaped: (sessionId: string) => void,
  ) {
    this.maxRunningPerOrg = readPositiveIntEnv(
      'HARNESYS_TERMINAL_MAX_PER_ORG',
      DEFAULT_MAX_RUNNING_PTYS_PER_ORG,
    );
    this.maxRunningGlobal = readPositiveIntEnv(
      'HARNESYS_TERMINAL_MAX_GLOBAL',
      DEFAULT_MAX_RUNNING_PTYS_GLOBAL,
    );
    this.idleTimeoutMs = readPositiveIntEnv(
      'HARNESYS_TERMINAL_IDLE_TIMEOUT_MS',
      DEFAULT_TERMINAL_IDLE_TIMEOUT_MS,
    );
    this.startIdleReaper();
  }

  private startIdleReaper(): void {
    if (this.idleTimeoutMs <= 0) {
      return;
    }
    const intervalMs = Math.min(
      IDLE_REAPER_MAX_INTERVAL_MS,
      Math.max(IDLE_REAPER_MIN_INTERVAL_MS, Math.floor(this.idleTimeoutMs / 2)),
    );
    const timer = setInterval(() => {
      this.reapIdleSessions();
    }, intervalMs);
    timer.unref();
    this.idleReaperTimer = timer;
  }

  assertPtyCapacity(orgId: string): void {
    const runningPtys = this.jobs.list({ mode: 'pty' }).filter((job) => job.status === 'running');
    if (runningPtys.length >= this.maxRunningGlobal) {
      throw new TerminalLimitExceededException('Global active terminal session limit reached', {
        limit: this.maxRunningGlobal,
        scope: 'global',
      });
    }
    const orgRunning = runningPtys.filter((job) => job.orgId === orgId).length;
    if (orgRunning >= this.maxRunningPerOrg) {
      throw new TerminalLimitExceededException(
        'Organization active terminal session limit reached',
        {
          limit: this.maxRunningPerOrg,
          orgId,
          scope: 'org',
        },
      );
    }
  }

  touch(sessionId: string): void {
    this.lastActivityAt.set(sessionId, Date.now());
  }

  trackSubscriber(sessionId: string, unsubscribe: () => void): () => void {
    this.subscriberCount.set(sessionId, (this.subscriberCount.get(sessionId) ?? 0) + 1);
    this.touch(sessionId);
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const next = (this.subscriberCount.get(sessionId) ?? 1) - 1;
      if (next <= 0) {
        this.subscriberCount.delete(sessionId);
      } else {
        this.subscriberCount.set(sessionId, next);
      }
      this.touch(sessionId);
      unsubscribe();
    };
  }

  forget(sessionId: string): void {
    this.subscriberCount.delete(sessionId);
    this.lastActivityAt.delete(sessionId);
  }

  reapIdleSessions(nowMs = Date.now()): number {
    if (this.idleTimeoutMs <= 0) {
      return 0;
    }
    let reaped = 0;
    for (const sessionId of this.trackedSessionIds()) {
      const job = this.jobs.get(sessionId);
      if (job?.status !== 'running' || job.mode !== 'pty') {
        continue;
      }
      if ((this.subscriberCount.get(sessionId) ?? 0) > 0) {
        continue;
      }
      const lastActive = this.lastActivityAt.get(sessionId) ?? Date.parse(job.createdAt);
      if (nowMs - lastActive >= this.idleTimeoutMs && this.jobs.kill(sessionId)) {
        reaped += 1;
        this.onReaped(sessionId);
      }
    }
    return reaped;
  }

  destroy(): void {
    if (this.idleReaperTimer !== null) {
      clearInterval(this.idleReaperTimer);
      this.idleReaperTimer = null;
    }
    for (const job of this.jobs.list()) {
      if (job.status === 'running') {
        this.jobs.kill(job.id);
      }
    }
    this.subscriberCount.clear();
    this.lastActivityAt.clear();
  }
}
