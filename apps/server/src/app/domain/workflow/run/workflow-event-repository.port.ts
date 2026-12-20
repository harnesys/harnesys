import type { WorkflowEventType } from '@harnesys/contracts';
import type { WorkflowEventRecord } from './workflow-run.ts';

export interface WorkflowEventAppendInput {
  runId: string;
  type: WorkflowEventType;
  payload: unknown;
  createdAt: string;
}

export abstract class WorkflowEventRepositoryPort {
  /** Appends an event with the next per-run sequence number (append-only). */
  abstract append(input: WorkflowEventAppendInput): Promise<WorkflowEventRecord>;
  abstract list(runId: string): Promise<WorkflowEventRecord[]>;
  abstract listAfter(
    runId: string,
    fromSeq: number,
    limit?: number,
  ): Promise<WorkflowEventRecord[]>;
  abstract latestSeq(runId: string): Promise<number>;
  abstract find(runId: string, seq: number): Promise<WorkflowEventRecord | undefined>;
}
