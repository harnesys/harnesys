import type { PlaceRunHandle } from './work-executor.ts';

function startGate(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface ActivePlacedRun {
  readonly orgId: string;
  readonly leaseEpoch: number;
  readonly handle: PlaceRunHandle;
  readonly settled: Promise<void>;
}

interface PlacementEntry {
  readonly orgId: string;
  readonly leaseEpoch: number;
  promise: Promise<void> | null;
}

export function isPlacementExpired(
  envelope: { expiresAt: string },
  nowMs: number = Date.now(),
): boolean {
  const expiresAtMs = Date.parse(envelope.expiresAt);
  return !Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs;
}

export interface PlacementPermit {
  readonly leaseEpoch: number;
  isCurrent(): boolean;
  attach(promise: Promise<void>): void;
  finish(): void;
}

export type PlacementStart =
  | { kind: 'start'; permit: PlacementPermit }
  | { kind: 'await'; promise: Promise<void> }
  | { kind: 'ignore' };

const SETTLED_RUNS_MAX = 1024;

export class PlacedRunSessions {
  private readonly runs = new Map<string, ActivePlacedRun>();
  private readonly placements = new Map<string, PlacementEntry>();
  private readonly settledEpochs = new Map<string, number>();
  private readonly starts = new Map<string, Promise<void>>();

  add(
    runId: string,
    orgId: string,
    leaseEpoch: number,
    handle: PlaceRunHandle,
    settled: Promise<void>,
  ): void {
    this.runs.set(runId, { orgId, leaseEpoch, handle, settled });
  }

  get(runId: string): PlaceRunHandle | undefined {
    return this.runs.get(runId)?.handle;
  }

  remove(runId: string, handle: PlaceRunHandle): void {
    if (this.runs.get(runId)?.handle === handle) {
      this.runs.delete(runId);
    }
  }

  markSettled(runId: string, leaseEpoch: number): void {
    if (leaseEpoch <= (this.settledEpochs.get(runId) ?? 0)) {
      return;
    }
    this.settledEpochs.delete(runId);
    this.settledEpochs.set(runId, leaseEpoch);
    if (this.settledEpochs.size > SETTLED_RUNS_MAX) {
      const oldest = this.settledEpochs.keys().next().value;
      if (oldest !== undefined) {
        this.settledEpochs.delete(oldest);
      }
    }
  }

  cancel(runId: string, reason?: string): void {
    this.placements.delete(runId);
    const run = this.runs.get(runId);
    if (run === undefined) {
      return;
    }
    run.handle.cancel(reason);
    this.runs.delete(runId);
  }

  async cancelOrg(orgId: string): Promise<void> {
    for (const [runId, entry] of [...this.placements]) {
      if (entry.orgId === orgId) {
        this.placements.delete(runId);
      }
    }
    const settled: Promise<void>[] = [];
    for (const [runId, run] of [...this.runs]) {
      if (run.orgId !== orgId) {
        continue;
      }
      run.handle.cancel();
      this.runs.delete(runId);
      settled.push(run.settled);
    }
    await Promise.all(settled);
  }

  async runStart<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.starts.get(runId) ?? Promise.resolve();
    const gate = startGate();
    const tail = previous.then(() => gate.promise);
    this.starts.set(runId, tail);
    await previous;
    try {
      return await work();
    } finally {
      gate.resolve();
      if (this.starts.get(runId) === tail) {
        this.starts.delete(runId);
      }
    }
  }

  startPlacement(runId: string, orgId: string, leaseEpoch: number): PlacementStart {
    const settledEpoch = this.settledEpochs.get(runId);
    if (settledEpoch !== undefined && leaseEpoch <= settledEpoch) {
      return { kind: 'ignore' };
    }
    const inFlight = this.placements.get(runId);
    if (inFlight !== undefined) {
      if (leaseEpoch < inFlight.leaseEpoch) {
        return { kind: 'ignore' };
      }
      if (leaseEpoch === inFlight.leaseEpoch) {
        return inFlight.promise === null
          ? { kind: 'ignore' }
          : { kind: 'await', promise: inFlight.promise };
      }
      this.cancel(runId);
      return this.beginPlacement(runId, orgId, leaseEpoch);
    }
    const activeEpoch = this.runs.get(runId)?.leaseEpoch;
    if (activeEpoch !== undefined && leaseEpoch <= activeEpoch) {
      return { kind: 'ignore' };
    }
    if (activeEpoch !== undefined) {
      this.cancel(runId);
    }
    return this.beginPlacement(runId, orgId, leaseEpoch);
  }

  private beginPlacement(runId: string, orgId: string, leaseEpoch: number): PlacementStart {
    const entry: PlacementEntry = { orgId, leaseEpoch, promise: null };
    this.placements.set(runId, entry);
    return {
      kind: 'start',
      permit: {
        leaseEpoch,
        isCurrent: () => this.placements.get(runId) === entry,
        attach: (promise) => {
          entry.promise = promise;
        },
        finish: () => {
          if (this.placements.get(runId) === entry) {
            this.placements.delete(runId);
          }
        },
      },
    };
  }
}
