import type {
  ActorRef,
  WorkflowHumanTaskResponse,
  WorkflowHumanTaskStatus,
} from '@harnesys/contracts';
import type { WorkflowHumanTaskRecord } from './workflow-run.ts';

export interface WorkflowHumanTaskListFilter {
  status?: WorkflowHumanTaskStatus;
  runId?: string;
  workflowId?: string;
  limit: number;
}

export interface WorkflowHumanTaskPatch {
  status?: WorkflowHumanTaskStatus;
  response?: WorkflowHumanTaskResponse | null | undefined;
  respondedBy?: ActorRef | null | undefined;
  answeredAt?: string | null;
  deadlineAt?: string | null;
}

export interface WorkflowHumanTaskAnswerInput {
  status: WorkflowHumanTaskStatus;
  response: WorkflowHumanTaskResponse | null | undefined;
  respondedBy: ActorRef | null | undefined;
  answeredAt: string;
}

export abstract class WorkflowHumanTaskRepositoryPort {
  abstract insert(task: WorkflowHumanTaskRecord): Promise<WorkflowHumanTaskRecord>;
  abstract find(orgId: string, taskId: string): Promise<WorkflowHumanTaskRecord | undefined>;
  abstract findById(taskId: string): Promise<WorkflowHumanTaskRecord | undefined>;
  abstract list(
    orgId: string,
    filter: WorkflowHumanTaskListFilter,
  ): Promise<WorkflowHumanTaskRecord[]>;
  abstract listByRun(orgId: string, runId: string): Promise<WorkflowHumanTaskRecord[]>;
  abstract listPendingWithDeadline(
    orgId: string,
    beforeIso: string,
  ): Promise<WorkflowHumanTaskRecord[]>;
  abstract update(
    orgId: string,
    taskId: string,
    patch: WorkflowHumanTaskPatch,
  ): Promise<WorkflowHumanTaskRecord | undefined>;
  /** Atomic pending -> answered transition; undefined when the task is no longer pending. */
  abstract answerIfPending(
    orgId: string,
    taskId: string,
    answer: WorkflowHumanTaskAnswerInput,
  ): Promise<WorkflowHumanTaskRecord | undefined>;
}
