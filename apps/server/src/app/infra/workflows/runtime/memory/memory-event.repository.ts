import type { WorkflowEventRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowEventAppendInput } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowEventRepositoryPort } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import { cloneValue, MemoryWorkflowStore } from './memory-workflow-store.ts';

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
