import { Injectable } from '@harnesys/brix';
import {
  type EscalationEvent,
  type EscalationEventListener,
  EscalationEventsPort,
} from '../../domain/escalation/escalation-events.port.ts';

@Injectable()
export class EscalationEventsAdapter extends EscalationEventsPort {
  private readonly listeners = new Set<EscalationEventListener>();

  subscribe(listener: EscalationEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(orgId: string, event: EscalationEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(orgId, event);
      } catch {
        // listener errors must not break emit fan-out
      }
    }
  }
}
