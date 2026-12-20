export const DEFAULT_STALL_WINDOW_MS = 120_000;
export const DEFAULT_STALL_MAX_RESTARTS = 5;

export type StallReason = 'stalled' | 'lost_reply' | 'abandoned';

export interface StallWatchdogOptions {
  /** No-activity window for the active model phase. */
  windowMs?: number;
  /** Maximum automatic restarts after a stall (default 5). */
  maxRestarts?: number;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
  onStall?: (reason: StallReason) => void;
}

export function stallWindowMsOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

export function stallMaxRestartsOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : DEFAULT_STALL_MAX_RESTARTS;
}

/**
 * Watches only the active model phase. It is armed when the provider stream
 * actually begins (not while the call is waiting for a quota lease, tool,
 * approval or durable wait) and is disarmed on completion. Any provider chunk
 * resets the window.
 */
export class ModelPhaseWatchdog {
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimer: (timer: ReturnType<typeof setTimeout>) => void;
  private readonly onStall: ((reason: StallReason) => void) | undefined;
  private active = false;
  private fired = false;
  private sawOutput = false;
  private lastActivityAt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: StallWatchdogOptions = {}) {
    this.windowMs = stallWindowMsOf(options.windowMs) ?? DEFAULT_STALL_WINDOW_MS;
    this.now = options.now ?? (() => Date.now());
    this.setTimer = options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimeout ?? ((timer) => clearTimeout(timer));
    this.onStall = options.onStall;
  }

  get isActive(): boolean {
    return this.active && !this.fired;
  }

  get lastActivity(): number {
    return this.lastActivityAt;
  }

  /** Model provider call has started; waiting before this point does not count. */
  start(): void {
    this.disarm();
    this.active = true;
    this.fired = false;
    this.sawOutput = false;
    this.touch();
  }

  /** A stream chunk arrived; output chunks mark the reply as started. */
  activity(hasOutput = false): void {
    if (!this.active || this.fired) {
      return;
    }
    if (hasOutput) {
      this.sawOutput = true;
    }
    this.touch();
  }

  /** Model phase finished (success or error); disarm without firing. */
  stop(): void {
    this.active = false;
    this.disarm();
  }

  /** Explicit call abortion while the model phase is still active. */
  abandon(): void {
    if (!this.active || this.fired) {
      return;
    }
    this.fire('abandoned');
  }

  private touch(): void {
    this.lastActivityAt = this.now();
    this.disarm();
    this.timer = this.setTimer(() => {
      this.timer = undefined;
      if (!this.active || this.fired) {
        return;
      }
      this.fire(this.sawOutput ? 'lost_reply' : 'stalled');
    }, this.windowMs);
  }

  private fire(reason: StallReason): void {
    this.fired = true;
    this.disarm();
    this.onStall?.(reason);
  }

  private disarm(): void {
    if (this.timer !== undefined) {
      this.clearTimer(this.timer);
      this.timer = undefined;
    }
  }
}

/** Tracks automatic restart budget across a single model call loop. */
export class StallRestartBudget {
  private used = 0;
  private readonly max: number;

  constructor(maxRestarts: number) {
    this.max = stallMaxRestartsOf(maxRestarts);
  }

  get remaining(): number {
    return Math.max(0, this.max - this.used);
  }

  get restarts(): number {
    return this.used;
  }

  /** Returns the zero-based restart number, or null when the limit is hit. */
  next(): number | null {
    if (this.used >= this.max) {
      return null;
    }
    const index = this.used;
    this.used += 1;
    return index;
  }
}

export class ModelStalledError extends Error {
  readonly code = 'model_stalled';
  readonly reason: StallReason;
  readonly restarts: number;

  constructor(reason: StallReason, restarts: number, windowMs: number) {
    super(
      `model call ${reason} after ${restarts} restart${restarts === 1 ? '' : 's'} ` +
        `(no activity for ${Math.round(windowMs / 1000)}s during the active model phase)`,
    );
    this.name = 'ModelStalledError';
    this.reason = reason;
    this.restarts = restarts;
  }
}
