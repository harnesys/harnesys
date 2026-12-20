import type {
  WorkflowAmendmentRecord,
  WorkflowArtifactRecord,
  WorkflowHumanTaskRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import type {
  WorkflowHumanTaskAnswerInput,
  WorkflowHumanTaskListFilter,
  WorkflowHumanTaskPatch,
} from '../../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import { cloneValue, MemoryWorkflowStore } from './memory-workflow-store.ts';

export class MemoryWorkflowAmendmentRepository extends WorkflowAmendmentRepositoryPort {
  constructor(private readonly store: MemoryWorkflowStore) {
    super();
  }

  override async find(
    orgId: string,
    amendmentId: string,
  ): Promise<WorkflowAmendmentRecord | undefined> {
    const row = this.store.amendments.get(amendmentId);
    if (row === undefined) {
      return undefined;
    }
    const run = this.store.runs.get(row.runId);
    if (run === undefined || run.orgId !== orgId) {
      return undefined;
    }
    return cloneValue(row);
  }

  override async listByRun(orgId: string, runId: string): Promise<WorkflowAmendmentRecord[]> {
    const run = this.store.runs.get(runId);
    if (run === undefined || run.orgId !== orgId) {
      return [];
    }
    return [...this.store.amendments.values()]
      .filter((row) => row.runId === runId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(cloneValue);
  }

  override async insert(amendment: WorkflowAmendmentRecord): Promise<WorkflowAmendmentRecord> {
    this.store.amendments.set(amendment.id, cloneValue(amendment));
    return cloneValue(amendment);
  }
}

export class MemoryWorkflowHumanTaskRepository extends WorkflowHumanTaskRepositoryPort {
  constructor(private readonly store: MemoryWorkflowStore) {
    super();
  }

  override async insert(task: WorkflowHumanTaskRecord): Promise<WorkflowHumanTaskRecord> {
    this.store.humanTasks.set(task.id, cloneValue(task));
    return cloneValue(task);
  }

  override async find(
    orgId: string,
    taskId: string,
  ): Promise<WorkflowHumanTaskRecord | undefined> {
    const task = this.store.humanTasks.get(taskId);
    return task === undefined || task.orgId !== orgId ? undefined : cloneValue(task);
  }

  override async findById(taskId: string): Promise<WorkflowHumanTaskRecord | undefined> {
    const task = this.store.humanTasks.get(taskId);
    return task === undefined ? undefined : cloneValue(task);
  }

  override async list(
    orgId: string,
    filter: WorkflowHumanTaskListFilter,
  ): Promise<WorkflowHumanTaskRecord[]> {
    const items: WorkflowHumanTaskRecord[] = [];
    for (const task of this.store.humanTasks.values()) {
      if (task.orgId !== orgId) {
        continue;
      }
      if (filter.status !== undefined && task.status !== filter.status) {
        continue;
      }
      if (filter.runId !== undefined && task.runId !== filter.runId) {
        continue;
      }
      if (filter.workflowId !== undefined) {
        const run = this.store.runs.get(task.runId);
        if (run === undefined || run.definitionId !== filter.workflowId) {
          continue;
        }
      }
      items.push(cloneValue(task));
    }
    return items
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, filter.limit);
  }

  override async listByRun(orgId: string, runId: string): Promise<WorkflowHumanTaskRecord[]> {
    return [...this.store.humanTasks.values()]
      .filter((task) => task.orgId === orgId && task.runId === runId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(cloneValue);
  }

  override async listPendingWithDeadline(
    orgId: string,
    beforeIso: string,
  ): Promise<WorkflowHumanTaskRecord[]> {
    return [...this.store.humanTasks.values()]
      .filter(
        (task) =>
          task.orgId === orgId &&
          task.status === 'pending' &&
          task.deadlineAt !== null &&
          task.deadlineAt !== undefined &&
          task.deadlineAt <= beforeIso,
      )
      .map(cloneValue);
  }

  override async update(
    orgId: string,
    taskId: string,
    patch: WorkflowHumanTaskPatch,
  ): Promise<WorkflowHumanTaskRecord | undefined> {
    const task = this.store.humanTasks.get(taskId);
    if (task === undefined || task.orgId !== orgId) {
      return undefined;
    }
    for (const key of Object.keys(patch) as Array<keyof WorkflowHumanTaskPatch>) {
      if (key in patch) {
        (task as unknown as Record<string, unknown>)[key] = cloneValue(patch[key]);
      }
    }
    return cloneValue(task);
  }

  override async answerIfPending(
    orgId: string,
    taskId: string,
    answer: WorkflowHumanTaskAnswerInput,
  ): Promise<WorkflowHumanTaskRecord | undefined> {
    const task = this.store.humanTasks.get(taskId);
    if (task === undefined || task.orgId !== orgId || task.status !== 'pending') {
      return undefined;
    }
    task.status = answer.status;
    task.response = cloneValue(answer.response);
    task.respondedBy = cloneValue(answer.respondedBy);
    task.answeredAt = answer.answeredAt;
    return cloneValue(task);
  }
}

export class MemoryWorkflowArtifactRepository extends WorkflowArtifactRepositoryPort {
  constructor(private readonly store: MemoryWorkflowStore) {
    super();
  }

  override async insert(artifact: WorkflowArtifactRecord): Promise<WorkflowArtifactRecord> {
    this.store.artifacts.set(artifact.id, cloneValue(artifact));
    return cloneValue(artifact);
  }

  override async find(
    orgId: string,
    artifactId: string,
  ): Promise<WorkflowArtifactRecord | undefined> {
    const artifact = this.store.artifacts.get(artifactId);
    return artifact === undefined || artifact.orgId !== orgId ? undefined : cloneValue(artifact);
  }

  override async listByRun(orgId: string, runId: string): Promise<WorkflowArtifactRecord[]> {
    return [...this.store.artifacts.values()]
      .filter((artifact) => artifact.orgId === orgId && artifact.runId === runId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(cloneValue);
  }

  override async listExpired(
    nowIso: string,
    limit = 100,
  ): Promise<WorkflowArtifactRecord[]> {
    return [...this.store.artifacts.values()]
      .filter((artifact) => artifactExpiredAt(artifact) <= nowIso)
      .slice(0, limit)
      .map(cloneValue);
  }

  override async delete(orgId: string, artifactId: string): Promise<boolean> {
    const artifact = this.store.artifacts.get(artifactId);
    if (artifact === undefined || artifact.orgId !== orgId) {
      return false;
    }
    this.store.artifacts.delete(artifactId);
    return true;
  }
}

export function artifactExpiredAt(artifact: WorkflowArtifactRecord): string {
  const match = /^(\d+)([hmd])$/.exec(artifact.retention);
  if (match === null) {
    return '9999-12-31T23:59:59.999Z';
  }
  const amount = Number.parseInt(match[1] as string, 10);
  const unit = match[2];
  const ms = amount * (unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 60_000);
  const created = Date.parse(artifact.createdAt);
  if (!Number.isFinite(created)) {
    return '9999-12-31T23:59:59.999Z';
  }
  return new Date(created + ms).toISOString();
}
