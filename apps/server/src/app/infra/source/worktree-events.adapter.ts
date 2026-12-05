import { Injectable } from '@harnesys/brix';
import type {
  WorktreeSettledEvent,
  WorktreeSettledListener,
} from '../../domain/source/worktree-events.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';

@Injectable()
export class WorktreeEventsAdapter extends WorktreeEventsPort {
  private readonly listeners = new Set<WorktreeSettledListener>();

  subscribe(listener: WorktreeSettledListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: WorktreeSettledEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // listener errors must not break emit fan-out
      }
    }
  }
}
