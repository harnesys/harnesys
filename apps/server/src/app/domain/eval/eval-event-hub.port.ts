import type { EvalEventFrame } from './eval-events.ts';

export interface EvalEventHubSubscription {
  drain(): EvalEventFrame[];
  overflowed(): boolean;
  closed(): boolean;
  close(): void;
}

export abstract class EvalEventHubPort {
  abstract publish(orgId: string, benchId: string, frame: EvalEventFrame): void;
  abstract subscribe(orgId: string, benchId: string, onPush: () => void): EvalEventHubSubscription;
  abstract closeAll(): void;
}
