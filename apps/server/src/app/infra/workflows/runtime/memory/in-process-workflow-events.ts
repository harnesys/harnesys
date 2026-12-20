import type {
  WorkflowRuntimeEvent,
  WorkflowRuntimeEventListener,
} from '../../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowRuntimeEventsPort } from '../../../../domain/workflow/run/workflow-runtime-events.port.ts';

export class InProcessWorkflowRuntimeEvents extends WorkflowRuntimeEventsPort {
  private readonly listeners = new Set<WorkflowRuntimeEventListener>();

  override emit(event: WorkflowRuntimeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // observer failures must not break run transitions
      }
    }
  }

  override subscribe(listener: WorkflowRuntimeEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
