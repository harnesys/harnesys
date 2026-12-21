import type { WorkflowEventType, WorkflowSpec, WorkflowWorktreeResult } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  type CompiledWorkflowPlan,
  createExpressionContext,
  type WorkflowExpressionContext,
  type WorkflowStepContextValue,
} from 'harnesys';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
  WorkflowRunPatch,
  WorkflowRunRecord,
  WorkflowStepPatch,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import type { WorkflowRuntimeSettings } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';
import { toExpressionContextValue } from './workflow-execution.context.ts';

export class WorkflowLeaseLostError extends Error {
  constructor(runId: string) {
    super(`workflow run lease lost: ${runId}`);
    this.name = 'WorkflowLeaseLostError';
  }
}

export class WorkflowExecutionSession {
  private readonly stepCache = new Map<string, WorkflowStepRecord>();
  private readonly attemptCache = new Map<string, WorkflowAttemptRecord[]>();
  private readonly itemWorktrees = new Map<string, WorkflowWorktreeResult>();

  constructor(
    public run: WorkflowRunRecord,
    readonly spec: WorkflowSpec,
    readonly plan: CompiledWorkflowPlan,
    readonly settings: WorkflowRuntimeSettings,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly events: WorkflowEventLogService,
    private readonly clock: WorkflowClockPort,
    initialSteps: WorkflowStepRecord[],
    private readonly lease?: { owner: string; epoch: number },
  ) {
    for (const step of initialSteps) {
      this.stepCache.set(step.pathKey, step);
    }
  }

  nowMs(): number {
    return this.clock.nowMs();
  }

  nowIso(): string {
    return new Date(this.clock.nowMs()).toISOString();
  }

  newId(): string {
    return this.clock.newId();
  }

  allSteps(): WorkflowStepRecord[] {
    return [...this.stepCache.values()].sort((left, right) =>
      left.pathKey.localeCompare(right.pathKey),
    );
  }

  getStep(pathKey: string): WorkflowStepRecord | undefined {
    return this.stepCache.get(pathKey);
  }

  getStepsUnder(prefix: string): WorkflowStepRecord[] {
    return this.allSteps().filter(
      (step) =>
        step.pathKey === prefix ||
        step.pathKey.startsWith(`${prefix}/`) ||
        step.pathKey.startsWith(`${prefix}[`),
    );
  }

  async insertStep(step: WorkflowStepRecord): Promise<WorkflowStepRecord> {
    const inserted = await this.steps.insert(step, this.run.orgId);
    this.stepCache.set(inserted.pathKey, inserted);
    return inserted;
  }

  async updateStep(
    pathKey: string,
    patch: WorkflowStepPatch,
  ): Promise<WorkflowStepRecord | undefined> {
    const updated = await this.steps.update(this.run.id, pathKey, patch, this.run.orgId);
    if (updated !== undefined) {
      this.stepCache.set(pathKey, updated);
    }
    return updated;
  }

  async listAttempts(step: WorkflowStepRecord): Promise<WorkflowAttemptRecord[]> {
    const cached = this.attemptCache.get(step.pathKey);
    if (cached !== undefined) {
      return cached;
    }
    const rows = await this.steps.listAttempts(step.id, this.run.orgId);
    this.attemptCache.set(step.pathKey, rows);
    return rows;
  }

  async insertAttempt(attempt: WorkflowAttemptRecord): Promise<WorkflowAttemptRecord> {
    const inserted = await this.steps.insertAttempt(attempt, this.run.orgId);
    const step = [...this.stepCache.values()].find((entry) => entry.id === attempt.stepId);
    if (step !== undefined) {
      const rows = await this.steps.listAttempts(step.id, this.run.orgId);
      this.attemptCache.set(step.pathKey, rows);
    }
    return inserted;
  }

  async updateAttempt(
    step: WorkflowStepRecord,
    attempt: number,
    patch: WorkflowAttemptPatch,
  ): Promise<WorkflowAttemptRecord | undefined> {
    const updated = await this.steps.updateAttempt(step.id, attempt, patch, this.run.orgId);
    const rows = await this.steps.listAttempts(step.id, this.run.orgId);
    this.attemptCache.set(step.pathKey, rows);
    return updated;
  }

  async updateRun(patch: WorkflowRunPatch): Promise<WorkflowRunRecord> {
    const updated =
      this.lease === undefined
        ? await this.runs.update(this.run.orgId, this.run.id, patch)
        : await this.runs.updateLeased({
            orgId: this.run.orgId,
            runId: this.run.id,
            owner: this.lease.owner,
            epoch: this.lease.epoch,
            patch,
            now: this.nowIso(),
          });
    if (updated === undefined) {
      if (this.lease !== undefined) {
        throw new WorkflowLeaseLostError(this.run.id);
      }
      return this.run;
    }
    this.run = updated;
    return this.run;
  }

  async record(type: WorkflowEventType, payload: unknown): Promise<void> {
    await this.events.record(this.run.id, type, payload, this.run.orgId);
  }

  emitRun(action: 'started' | 'updated' | 'settled', humanTaskId?: string): void {
    this.events.emitRun(this.run, action, humanTaskId);
  }

  async countOrgActiveAgentAttempts(): Promise<number> {
    return await this.steps.countActiveAgentAttempts(this.run.orgId);
  }

  async countActiveAgentStepsInRun(): Promise<number> {
    let count = 0;
    for (const step of this.allSteps()) {
      if (
        step.nodeType !== 'agent' ||
        (step.status !== 'running' &&
          step.status !== 'waiting' &&
          step.status !== 'waiting_capacity')
      ) {
        continue;
      }
      const attempts = await this.listAttempts(step);
      if (attempts.some((attempt) => attempt.status === 'running')) {
        count += 1;
      }
    }
    return count;
  }

  buildContext(
    scopePrefix: string,
    extras: {
      item?: unknown;
      index?: number;
      items?: readonly unknown[];
      iteration?: number;
    } = {},
  ): WorkflowExpressionContext {
    const steps: Record<string, WorkflowStepContextValue> = {};
    const settledAtByNode = new Map<string, string>();
    for (const step of this.visibleSteps(scopePrefix)) {
      const existing = settledAtByNode.get(step.nodeId);
      const settled = step.settledAt ?? '';
      if (existing === undefined || settled >= existing) {
        steps[step.nodeId] = toExpressionContextValue(step);
        settledAtByNode.set(step.nodeId, settled);
      }
    }
    const inputs =
      this.run.inputs !== null &&
      typeof this.run.inputs === 'object' &&
      !Array.isArray(this.run.inputs)
        ? (this.run.inputs as Record<string, unknown>)
        : {};
    return createExpressionContext({
      inputs,
      steps,
      ...(extras.item === undefined ? {} : { item: extras.item }),
      ...(extras.index === undefined ? {} : { index: extras.index }),
      ...(extras.items === undefined ? {} : { items: extras.items }),
      ...(extras.iteration === undefined ? {} : { iteration: extras.iteration }),
    });
  }

  visibleSteps(scopePrefix: string): WorkflowStepRecord[] {
    const allowed = ancestorPrefixes(scopePrefix);
    return this.allSteps().filter((step) => isVisible(step.pathKey, scopePrefix, allowed));
  }

  setItemWorktree(prefix: string, result: WorkflowWorktreeResult): void {
    this.itemWorktrees.set(prefix, result);
  }

  getItemWorktree(prefix: string): WorkflowWorktreeResult | undefined {
    return this.itemWorktrees.get(prefix);
  }

  itemScopePrefixesOf(pathKey: string): string[] {
    const segments = pathKey.split('/');
    const prefixes: string[] = [];
    let built = '';
    for (const segment of segments) {
      built = built.length === 0 ? segment : `${built}/${segment}`;
      if (/\[[0-9]+\]$/.test(segment)) {
        prefixes.push(built);
      }
    }
    return prefixes;
  }

  itemWorktreeFor(pathKey: string): WorkflowWorktreeResult | undefined {
    const prefixes = this.itemScopePrefixesOf(pathKey);
    for (let index = prefixes.length - 1; index >= 0; index -= 1) {
      const prefix = prefixes[index];
      if (prefix !== undefined) {
        const found = this.itemWorktrees.get(prefix);
        if (found !== undefined) {
          return found;
        }
      }
    }
    return undefined;
  }
}

export function graphPrefixOf(prefix: string): string {
  return prefix;
}

export function findCompiledGraphNode(graph: CompiledWorkflowGraph, nodeId: string) {
  return graph.nodes[nodeId];
}

function ancestorPrefixes(scopePrefix: string): string[] {
  if (scopePrefix === 'root') {
    return ['root'];
  }
  const segments = scopePrefix.split('/');
  const prefixes: string[] = [];
  for (let index = 1; index <= segments.length; index += 1) {
    prefixes.push(segments.slice(0, index).join('/'));
  }
  return prefixes;
}

function isScopeInstanceSegment(segment: string): boolean {
  return /\[[0-9]+\]$/.test(segment) || segment.startsWith('branch:');
}

function isVisible(stepPath: string, scopePrefix: string, allowed: string[]): boolean {
  if (stepPath === scopePrefix) {
    return true;
  }
  if (stepPath.startsWith(`${scopePrefix}/`)) {
    return true;
  }
  let best = '';
  for (const prefix of allowed) {
    if (stepPath.startsWith(`${prefix}/`) && prefix.length > best.length) {
      best = prefix;
    }
  }
  if (best.length === 0) {
    return false;
  }
  const remainder = stepPath.slice(best.length + 1);
  if (remainder.length === 0) {
    return true;
  }
  const first = remainder.split('/')[0] ?? '';
  return !isScopeInstanceSegment(first);
}
