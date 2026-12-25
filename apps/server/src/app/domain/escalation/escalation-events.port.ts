import type { EscalationEventRecord } from './escalation.ts';

export interface EscalationEvent {
  type: 'finished';
  event: EscalationEventRecord;
}

export type EscalationEventListener = (orgId: string, event: EscalationEvent) => void;

export abstract class EscalationEventsPort {
  abstract subscribe(listener: EscalationEventListener): () => void;
  abstract emit(orgId: string, event: EscalationEvent): void;
}
