import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
  WorkflowStepPatch,
  WorkflowStepRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowStepRepositoryPort } from '../../../../domain/workflow/run/workflow-step-repository.port.ts';
import { cloneValue, MemoryWorkflowStore } from './memory-workflow-store.ts';

export class MemoryWorkflowStepRepository extends WorkflowStepRepositoryPort {
  constructor(private readonly store: MemoryWorkflowStore) {
    super();
  }

  override async listByRun(runId: string): Promise<WorkflowStepRecord[]> {
    return [...this.store.steps.values()]
      .filter((step) => step.runId === runId)
      .sort((left, right) => left.pathKey.localeCompare(right.pathKey))
      .map(cloneValue);
  }

  override async find(runId: string, pathKey: string): Promise<WorkflowStepRecord | undefined> {
    const step = this.store.steps.get(this.store.stepKey(runId, pathKey));
    return step === undefined ? undefined : cloneValue(step);
  }

  override async findById(stepId: string): Promise<WorkflowStepRecord | undefined> {
    for (const step of this.store.steps.values()) {
      if (step.id === stepId) {
        return cloneValue(step);
      }
    }
    return undefined;
  }

  override async insert(step: WorkflowStepRecord): Promise<WorkflowStepRecord> {
    const key = this.store.stepKey(step.runId, step.pathKey);
    if (this.store.steps.has(key)) {
      throw new Error(`duplicate workflow step path key: ${step.pathKey}`);
    }
    this.store.steps.set(key, cloneValue(step));
    return cloneValue(step);
  }

  override async update(
    runId: string,
    pathKey: string,
    patch: WorkflowStepPatch,
  ): Promise<WorkflowStepRecord | undefined> {
    const step = this.store.steps.get(this.store.stepKey(runId, pathKey));
    if (step === undefined) {
      return undefined;
    }
    applyStepPatch(step, patch);
    return cloneValue(step);
  }

  override async updateById(
    stepId: string,
    patch: WorkflowStepPatch,
  ): Promise<WorkflowStepRecord | undefined> {
    const step = await this.findRecordById(stepId);
    if (step === undefined) {
      return undefined;
    }
    applyStepPatch(step, patch);
    return cloneValue(step);
  }

  override async listAttempts(stepId: string): Promise<WorkflowAttemptRecord[]> {
    return [...this.store.attempts.values()]
      .filter((attempt) => attempt.stepId === stepId)
      .sort((left, right) => left.attempt - right.attempt)
      .map(cloneValue);
  }

  override async findAttempt(
    stepId: string,
    attempt: number,
  ): Promise<WorkflowAttemptRecord | undefined> {
    const row = this.store.attempts.get(this.store.attemptKey(stepId, attempt));
    return row === undefined ? undefined : cloneValue(row);
  }

  override async insertAttempt(attempt: WorkflowAttemptRecord): Promise<WorkflowAttemptRecord> {
    const key = this.store.attemptKey(attempt.stepId, attempt.attempt);
    if (this.store.attempts.has(key)) {
      throw new Error(`duplicate workflow attempt ${attempt.attempt} for step ${attempt.stepId}`);
    }
    this.store.attempts.set(key, cloneValue(attempt));
    return cloneValue(attempt);
  }

  override async updateAttempt(
    stepId: string,
    attempt: number,
    patch: WorkflowAttemptPatch,
  ): Promise<WorkflowAttemptRecord | undefined> {
    const row = this.store.attempts.get(this.store.attemptKey(stepId, attempt));
    if (row === undefined) {
      return undefined;
    }
    for (const key of Object.keys(patch) as Array<keyof WorkflowAttemptPatch>) {
      if (key in patch) {
        (row as unknown as Record<string, unknown>)[key] = cloneValue(patch[key]);
      }
    }
    return cloneValue(row);
  }

  override async countActiveAgentAttempts(orgId: string): Promise<number> {
    let count = 0;
    for (const attempt of this.store.attempts.values()) {
      if (attempt.status !== 'running') {
        continue;
      }
      const step = await this.findRecordById(attempt.stepId);
      if (step === undefined || step.nodeType !== 'agent') {
        continue;
      }
      const run = this.store.runs.get(step.runId);
      if (
        run?.orgId === orgId &&
        run.status !== 'completed' &&
        run.status !== 'failed' &&
        run.status !== 'cancelled' &&
        run.status !== 'timeout'
      ) {
        count += 1;
      }
    }
    return count;
  }

  override async listRunningAttempts(orgId: string): Promise<WorkflowAttemptRecord[]> {
    const result: WorkflowAttemptRecord[] = [];
    for (const attempt of this.store.attempts.values()) {
      if (attempt.status !== 'running') {
        continue;
      }
      const step = await this.findRecordById(attempt.stepId);
      if (step === undefined) {
        continue;
      }
      const run = this.store.runs.get(step.runId);
      if (run?.orgId === orgId) {
        result.push(cloneValue(attempt));
      }
    }
    return result;
  }

  private async findRecordById(stepId: string): Promise<WorkflowStepRecord | undefined> {
    for (const step of this.store.steps.values()) {
      if (step.id === stepId) {
        return step;
      }
    }
    return undefined;
  }
}

function applyStepPatch(step: WorkflowStepRecord, patch: WorkflowStepPatch): void {
  for (const key of Object.keys(patch) as Array<keyof WorkflowStepPatch>) {
    if (key in patch) {
      (step as unknown as Record<string, unknown>)[key] = cloneValue(patch[key]);
    }
  }
}
