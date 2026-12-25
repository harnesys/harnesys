import type { EvalBenchChange, EvalEventFrame } from './eval-events.ts';

export interface EvalEventHubSubscription {
  drain(): EvalEventFrame[];
  overflowed(): boolean;
  closed(): boolean;
  close(): void;
}

export interface EvalChangeHubSubscription {
  drain(): EvalBenchChange[];
  closed(): boolean;
  close(): void;
}

export type EvalFrameListener = (orgId: string, benchId: string, frame: EvalEventFrame) => void;

export type EvalChangeListener = (orgId: string, benchId: string, change: EvalBenchChange) => void;

export abstract class EvalEventHubPort {
  abstract publish(orgId: string, benchId: string, frame: EvalEventFrame): void;
  abstract subscribe(orgId: string, benchId: string, onPush: () => void): EvalEventHubSubscription;
  abstract publishChange(orgId: string, benchId: string, change: EvalBenchChange): void;
  abstract subscribeChanges(
    orgId: string,
    benchId: string,
    onPush: () => void,
  ): EvalChangeHubSubscription;
  abstract closeAll(): void;

  /** Org-wide feed observer for every published frame. Default no-op keeps test fakes compatible. */
  subscribeAllFrames(_listener: EvalFrameListener): () => void {
    return () => undefined;
  }

  /** Org-wide feed observer for every published bench change. Default no-op keeps test fakes compatible. */
  subscribeAllChanges(_listener: EvalChangeListener): () => void {
    return () => undefined;
  }
}
