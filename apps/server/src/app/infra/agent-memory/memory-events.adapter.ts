import { Injectable } from '@harnesys/brix';
import {
  MemoryEventsPort,
  type MemoryFactsChangedEvent,
  type MemoryFactsChangedListener,
} from '../../domain/agent/memory-events.port.ts';

@Injectable()
export class MemoryEventsAdapter extends MemoryEventsPort {
  private readonly listeners = new Set<MemoryFactsChangedListener>();

  publish(orgId: string, event: MemoryFactsChangedEvent): void {
    for (const listener of this.listeners) {
      try {
        listener({ orgId, ...event });
      } catch {
        // listener errors must not break publish fan-out
      }
    }
  }

  subscribe(listener: MemoryFactsChangedListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
