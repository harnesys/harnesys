import type { WorkflowRunRecord, WorkflowHumanTaskRecord } from './workflow-run.ts';

export type WorkflowRuntimeEvent =
  | {
      type: 'run';
      action: 'created' | 'started' | 'updated' | 'settled';
      orgId: string;
      run: WorkflowRunRecord;
      humanTaskId?: string;
      at: string;
    }
  | {
      type: 'human';
      action: 'requested' | 'responded' | 'expired' | 'cancelled';
      orgId: string;
      run: WorkflowRunRecord;
      task: WorkflowHumanTaskRecord;
      at: string;
    };

export type WorkflowRuntimeEventListener = (event: WorkflowRuntimeEvent) => void;

export abstract class WorkflowRuntimeEventsPort {
  abstract emit(event: WorkflowRuntimeEvent): void;
  abstract subscribe(listener: WorkflowRuntimeEventListener): () => void;
}
