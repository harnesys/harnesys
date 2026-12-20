import { Injectable } from '@harnesys/brix';
import type {
  WorkflowDefinitionEvent,
  WorkflowDefinitionEventListener,
} from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';

@Injectable()
export class InProcessWorkflowDefinitionEvents extends WorkflowDefinitionEventsPort {
  private readonly listeners = new Set<WorkflowDefinitionEventListener>();

  override emit(event: WorkflowDefinitionEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // observer failures must not break definition mutations
      }
    }
  }

  override subscribe(listener: WorkflowDefinitionEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
