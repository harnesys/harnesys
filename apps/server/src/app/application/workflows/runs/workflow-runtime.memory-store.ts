import type {
  WorkflowDefinitionEvent,
  WorkflowDefinitionEventListener,
} from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import type { WorkflowEventAppendInput } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import type {
  WorkflowAmendmentRecord,
  WorkflowArtifactRecord,
  WorkflowAttemptRecord,
  WorkflowEventRecord,
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type {
  WorkflowRuntimeEvent,
  WorkflowRuntimeEventListener,
} from '../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowRuntimeEventsPort } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';

export function cloneValue<T>(value: T): T {
  return value === undefined ? value : (structuredClone(value) as T);
}

export class MemoryWorkflowStore {
  readonly runs = new Map<string, WorkflowRunRecord>();
  readonly steps = new Map<string, WorkflowStepRecord>();
  readonly attempts = new Map<string, WorkflowAttemptRecord>();
  readonly amendments = new Map<string, WorkflowAmendmentRecord>();
  readonly humanTasks = new Map<string, WorkflowHumanTaskRecord>();
  readonly artifacts = new Map<string, WorkflowArtifactRecord>();
  readonly events = new Map<string, WorkflowEventRecord[]>();
  readonly eventSeq = new Map<string, number>();
  readonly stepKey = (runId: string, pathKey: string): string => `${runId}\u0000${pathKey}`;
  readonly attemptKey = (stepId: string, attempt: number): string => `${stepId}\u0000${attempt}`;

  findRun(runId: string): WorkflowRunRecord | undefined {
    return this.runs.get(runId);
  }
}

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

export class MemoryWorkflowEventRepository extends WorkflowEventRepositoryPort {
  constructor(private readonly store: MemoryWorkflowStore) {
    super();
  }

  override async append(input: WorkflowEventAppendInput): Promise<WorkflowEventRecord> {
    const seq = (this.store.eventSeq.get(input.runId) ?? 0) + 1;
    this.store.eventSeq.set(input.runId, seq);
    const event: WorkflowEventRecord = {
      id: `${input.runId}-${seq}`,
      runId: input.runId,
      seq,
      type: input.type,
      payload: cloneValue(input.payload),
      createdAt: input.createdAt,
    };
    const list = this.store.events.get(input.runId) ?? [];
    list.push(event);
    this.store.events.set(input.runId, list);
    return cloneValue(event);
  }

  override async list(runId: string): Promise<WorkflowEventRecord[]> {
    return (this.store.events.get(runId) ?? []).map(cloneValue);
  }

  override async listAfter(
    runId: string,
    fromSeq: number,
    limit = 500,
  ): Promise<WorkflowEventRecord[]> {
    return (this.store.events.get(runId) ?? [])
      .filter((event) => event.seq > fromSeq)
      .slice(0, limit)
      .map(cloneValue);
  }

  override async latestSeq(runId: string): Promise<number> {
    return this.store.eventSeq.get(runId) ?? 0;
  }

  override async find(runId: string, seq: number): Promise<WorkflowEventRecord | undefined> {
    return (this.store.events.get(runId) ?? []).find((event) => event.seq === seq);
  }
}
