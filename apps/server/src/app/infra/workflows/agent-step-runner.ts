import { createHash } from 'node:crypto';
import type { ThreadPolicy, WorkspaceRef } from '@harnesys/contracts';
import {
  type PermissionMap,
  RUN_TERMINAL_STATUSES,
  type SessionEvent,
  validateToolInput,
} from 'harnesys';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  AgentStepAdmissionPort,
  AgentStepAdmissionRequest,
} from '../../domain/fleet/agent-step-admission.port.ts';
import type { PlacementTrigger } from '../../domain/fleet/pending-placement.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  isHiddenThreadKind,
  type ThreadRecord,
  WORKFLOW_THREAD_KIND,
} from '../../domain/thread/thread.ts';
import type { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import type { RunCancellationService } from '../../application/threads/run-cancellation.service.ts';

export interface WorkflowAgentStepCapabilities {
  /** Strict subset allowlist of tool names; intersect with the agent's own set. */
  tools?: string[];
  /** Additional tools removed for this step. */
  disabledTools?: string[];
  /** Strict subset allowlist of pack names; other declared packs are disabled. */
  allowedPacks?: string[];
  /** Extra permission constraints intersected with the agent policy. */
  permissions?: PermissionMap;
}

export interface WorkflowAgentStepStartRequest {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
  agentId: string;
  prompt: string;
  outputSchema?: Record<string, unknown>;
  modeId?: string;
  workspaceRef?: WorkspaceRef;
  capabilities?: WorkflowAgentStepCapabilities;
  permissions?: PermissionMap;
  trigger?: PlacementTrigger;
  startedByUserId?: string;
  clientEventId?: string;
}

export interface WorkflowAgentStepUsage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface WorkflowAgentStepInterrupt {
  askId: string;
  reason?: string;
  source?: string;
  tool?: {
    name: string;
    input: unknown;
    toolCallId: string;
    operation?: string;
    subject?: unknown;
  };
  schema?: Record<string, unknown>;
}

export interface WorkflowAgentStepError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type WorkflowAgentStepState =
  | {
      status: 'completed';
      threadId: string;
      runId: string;
      output: unknown;
      structured?: unknown;
      text?: string;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'failed';
      threadId: string;
      runId: string;
      error: WorkflowAgentStepError;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'cancelled';
      threadId: string;
      runId: string;
      reason?: string;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'needs_input';
      threadId: string;
      runId: string;
      interrupt: WorkflowAgentStepInterrupt;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'waiting';
      threadId: string;
      runId: string;
      wakeKey?: string;
      fireAt?: number;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'queued' | 'running';
      threadId: string;
      runId: string;
      waitingForProfileId?: string;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'deferred';
      threadId: string;
      runId: string;
      code: string;
      reason: string;
      details?: Record<string, unknown>;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'unknown';
      threadId: string;
      runId: string;
      usage: WorkflowAgentStepUsage;
    };

export interface WorkflowAgentStepStartOutcome {
  /** Deterministic hidden thread and run ids for this attempt. */
  threadId: string;
  runId: string;
  state: WorkflowAgentStepState;
}

export interface WorkflowAgentStepInspectInput {
  orgId: string;
  runId: string;
  threadId?: string;
  outputSchema?: Record<string, unknown>;
}

export interface WorkflowAgentStepCancelInput {
  orgId: string;
  threadId: string;
  runId: string;
  reason?: string;
}

export interface WorkflowAgentStepRunnerDeps {
  threads: ThreadRepositoryPort;
  members: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  agents: AgentRegistryPort;
  executor: LocalExecutorPort;
  sendThreadRun: Pick<SendThreadRunUseCase, 'executeWithDeferral'>;
  cancelRun?: Pick<RunCancellationService, 'cancel'>;
  admission?: AgentStepAdmissionPort;
  sleep?: (ms: number) => Promise<void>;
}

const EMPTY_USAGE: WorkflowAgentStepUsage = {
  modelCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
};

function stableUuid(prefix: string): string {
  const h = createHash('sha256').update(prefix).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function workflowAgentStepThreadIdOf(input: {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
}): string {
  return stableUuid(
    `workflow-agent-thread:${input.orgId}:${input.workflowRunId}:${input.stepPathKey}:${input.attempt}`,
  );
}

export function workflowAgentStepRunIdOf(input: {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
}): string {
  return stableUuid(
    `workflow-agent-run:${input.orgId}:${input.workflowRunId}:${input.stepPathKey}:${input.attempt}`,
  );
}

function parseOutputText(text: string): { ok: boolean; value?: unknown; error?: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, error: 'agent returned no final answer' };
  }
  const candidates = [trimmed];
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced?.[1] !== undefined) {
    candidates.unshift(fenced[1]);
  }
  for (const candidate of candidates) {
    try {
      return { ok: true, value: JSON.parse(candidate) as unknown };
    } catch {
      // try next candidate
    }
  }
  return { ok: false, error: 'agent final answer is not valid JSON' };
}

function finalTextOf(events: readonly SessionEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i] as unknown as Record<string, unknown> | undefined;
    if (!event) {
      continue;
    }
    if (event.type === 'run.completed' && typeof event.text === 'string' && event.text.trim()) {
      return event.text;
    }
    if (event.type === 'done' && typeof event.text === 'string' && event.text.trim()) {
      return event.text;
    }
    if (
      event.type === 'model.usage' &&
      typeof event.text === 'string' &&
      event.text.trim() &&
      event.finishReason !== 'tool-calls'
    ) {
      return event.text;
    }
  }
  return undefined;
}

function usageOf(events: readonly SessionEvent[]): WorkflowAgentStepUsage {
  const usage: WorkflowAgentStepUsage = { ...EMPTY_USAGE };
  for (const event of events) {
    const rec = event as unknown as Record<string, unknown>;
    if (rec.type !== 'model.usage') {
      continue;
    }
    usage.modelCalls += 1;
    const u = (rec.usage ?? {}) as Record<string, unknown>;
    const num = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) ? value : 0;
    usage.inputTokens += num(u.promptTokens ?? u.inputTokens ?? u.input);
    usage.outputTokens += num(u.generatedTokens ?? u.outputTokens ?? u.output);
    usage.cacheReadTokens += num(u.cacheReadTokens ?? u.cacheRead);
    usage.cacheWriteTokens += num(u.cacheWriteTokens ?? u.cacheWrite);
    usage.costUsd += num(rec.costUsd);
  }
  return usage;
}

function interruptOf(
  events: readonly SessionEvent[],
  interruptId: string | undefined,
): WorkflowAgentStepInterrupt {
  let found: Record<string, unknown> | undefined;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const rec = events[i] as unknown as Record<string, unknown> | undefined;
    if (rec?.type === 'ask' && (interruptId === undefined || rec.askId === interruptId)) {
      found = rec;
      break;
    }
  }
  const askId =
    interruptId ?? (typeof found?.askId === 'string' ? found.askId : '');
  return {
    askId,
    ...(typeof found?.prompt === 'string' ? { reason: found.prompt } : {}),
    ...(typeof found?.source === 'string' ? { source: found.source } : {}),
    ...(found?.tool !== undefined
      ? { tool: found.tool as WorkflowAgentStepInterrupt['tool'] }
      : {}),
    ...(found?.schema && typeof found.schema === 'object'
      ? { schema: found.schema as Record<string, unknown> }
      : {}),
  };
}

function failureOf(events: readonly SessionEvent[]): WorkflowAgentStepError | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const rec = events[i] as unknown as Record<string, unknown> | undefined;
    if (rec?.type === 'run.failed') {
      return {
        code: typeof rec.code === 'string' && rec.code ? rec.code : 'run_failed',
        message:
          typeof rec.message === 'string' && rec.message
            ? rec.message
            : 'workflow agent run failed',
      };
    }
  }
  return undefined;
}

function cancelReasonOf(events: readonly SessionEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const rec = events[i] as unknown as Record<string, unknown> | undefined;
    if (rec?.type === 'run.cancelled') {
      return typeof rec.reason === 'string' ? rec.reason : undefined;
    }
  }
  return undefined;
}

function promptWithSchema(
  prompt: string,
  outputSchema: Record<string, unknown> | undefined,
): string {
  if (outputSchema === undefined) {
    return prompt;
  }
  return [
    prompt,
    '',
    '[structured-output]',
    'Return only a JSON value that matches this JSON Schema. Do not wrap it in prose or markdown fences.',
    JSON.stringify(outputSchema),
  ].join('\n');
}

function hiddenThreadPolicy(): ThreadPolicy {
  return { version: 2, historyMode: 'none', responderMode: 'mention' };
}

/**
 * Runs one workflow agent-step attempt as an ordinary root-run in its own
 * hidden workflow thread. Uses the existing run engine, claim, placement and
 * cancellation paths; no in-memory spawn/map registry is involved.
 */
export class WorkflowAgentStepRunner {
  constructor(private readonly deps: WorkflowAgentStepRunnerDeps) {}

  idsOf(request: {
    orgId: string;
    workflowRunId: string;
    stepPathKey: string;
    attempt: number;
  }): { threadId: string; runId: string } {
    return {
      threadId: workflowAgentStepThreadIdOf(request),
      runId: workflowAgentStepRunIdOf(request),
    };
  }

  async start(request: WorkflowAgentStepStartRequest): Promise<WorkflowAgentStepStartOutcome> {
    const { threadId, runId } = this.idsOf(request);
    const result = (state: WorkflowAgentStepState): WorkflowAgentStepStartOutcome => ({
      threadId,
      runId,
      state,
    });
    const agent = await this.deps.agents.findById(request.orgId, request.agentId);
    if (agent === undefined) {
      return result({
        status: 'failed',
        threadId,
        runId,
        error: { code: 'agent_not_found', message: `agent not found: ${request.agentId}` },
        usage: { ...EMPTY_USAGE },
      });
    }
    const existingRun = await this.deps.executor
      .lifecycle(request.orgId)
      .then((lifecycle) => lifecycle.get(runId));
    if (existingRun !== null) {
      return result(
        await this.inspect({
          orgId: request.orgId,
          runId,
          threadId,
          ...(request.outputSchema === undefined ? {} : { outputSchema: request.outputSchema }),
        }),
      );
    }
    const admission = await this.admitStep(request, agent, threadId, runId);
    if (admission !== null) {
      return result(admission);
    }
    try {
      await this.ensureHiddenThread(request, agent, threadId);
    } catch (error) {
      return result({
        status: 'failed',
        threadId,
        runId,
        error: {
          code: (error as { code?: string }).code ?? 'workflow_thread_create_failed',
          message: error instanceof Error ? error.message : String(error),
        },
        usage: { ...EMPTY_USAGE },
      });
    }
    try {
      const sent = await this.deps.sendThreadRun.executeWithDeferral(
        {
          orgId: request.orgId,
          threadId,
          runId,
          attribution: {
            via: 'agent',
            ...(request.startedByUserId === undefined
              ? {}
              : { startedByUserId: request.startedByUserId }),
          },
          trigger: request.trigger ?? { kind: 'chat', id: threadId },
          body: {
            text: promptWithSchema(request.prompt, request.outputSchema),
            agentId: request.agentId,
            origin: 'workflow',
            ...(request.modeId === undefined ? {} : { mode: request.modeId }),
            ...(request.workspaceRef === undefined ? {} : { workspaceRef: request.workspaceRef }),
            ...(request.clientEventId === undefined
              ? {}
              : { clientEventId: request.clientEventId }),
          },
        },
        {},
      );
      const accepted = sent.accepted;
      if (accepted.status === 'stored') {
        return result({
          status: 'failed',
          threadId,
          runId,
          error: {
            code: 'workflow_step_start_rejected',
            message:
              accepted.message ??
              `workflow agent step run was stored instead of started (${accepted.reason})`,
            details: { reason: accepted.reason, threadId },
          },
          usage: { ...EMPTY_USAGE },
        });
      }
      if (accepted.status === 'waiting') {
        return result({
          status: 'deferred',
          threadId,
          runId: accepted.runId,
          code: 'capacity_queued',
          reason: 'agent step run is waiting for placement/capacity',
          ...(accepted.waitingForProfileId === undefined
            ? {}
            : { details: { waitingForProfileId: accepted.waitingForProfileId } }),
          usage: { ...EMPTY_USAGE },
        });
      }
      return result(
        await this.inspect({
          orgId: request.orgId,
          runId: accepted.runId,
          threadId,
          ...(request.outputSchema === undefined ? {} : { outputSchema: request.outputSchema }),
        }),
      );
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      const message = error instanceof Error ? error.message : String(error);
      return result({
        status: 'failed',
        threadId,
        runId,
        error: {
          code: typeof code === 'string' && code ? code : 'workflow_step_start_failed',
          message,
        },
        usage: { ...EMPTY_USAGE },
      });
    }
  }

  /** Reconcile a step attempt against the actual run status and events. */
  async inspect(input: WorkflowAgentStepInspectInput): Promise<WorkflowAgentStepState> {
    const lifecycle = await this.deps.executor.lifecycle(input.orgId);
    const record = await lifecycle.get(input.runId);
    const threadId = input.threadId ?? record?.threadId ?? '';
    if (record === null) {
      return { status: 'unknown', threadId, runId: input.runId, usage: { ...EMPTY_USAGE } };
    }
    const eventsStore = await this.deps.executor.events(input.orgId);
    const events = await eventsStore.listByRun(input.runId);
    const usage = usageOf(events);
    const base = { threadId: record.threadId, runId: input.runId, usage };
    if (record.status === 'completed') {
      const text = finalTextOf(events);
      if (input.outputSchema !== undefined) {
        const parsed = parseOutputText(text ?? '');
        if (!parsed.ok) {
          return {
            status: 'failed',
            ...base,
            error: {
              code: 'invalid_structured_output',
              message: parsed.error ?? 'agent returned no structured output',
              details: { rawText: text ?? null },
            },
          };
        }
        const validation = validateToolInput(input.outputSchema, parsed.value);
        if (!validation.ok) {
          return {
            status: 'failed',
            ...base,
            error: {
              code: 'invalid_structured_output',
              message: `agent output did not match the schema: ${validation.errors ?? 'invalid'}`,
              details: { rawText: text ?? null, errors: validation.errors ?? null },
            },
          };
        }
        return {
          status: 'completed',
          ...base,
          output: parsed.value,
          structured: parsed.value,
          ...(text === undefined ? {} : { text }),
        };
      }
      return {
        status: 'completed',
        ...base,
        output: text ?? null,
        ...(text === undefined ? {} : { text }),
      };
    }
    if (record.status === 'failed') {
      return {
        status: 'failed',
        ...base,
        error: failureOf(events) ?? {
          code: 'run_failed',
          message: 'workflow agent run failed',
        },
      };
    }
    if (record.status === 'cancelled') {
      const reason = cancelReasonOf(events);
      return { status: 'cancelled', ...base, ...(reason === undefined ? {} : { reason }) };
    }
    if (record.status === 'dead_lettered') {
      return {
        status: 'failed',
        ...base,
        error: failureOf(events) ?? {
          code: 'dead_lettered',
          message: 'workflow agent run was dead-lettered',
        },
      };
    }
    if (record.status === 'needs_input') {
      return {
        status: 'needs_input',
        ...base,
        interrupt: interruptOf(events, record.interruptId),
      };
    }
    if (record.status === 'waiting') {
      return {
        status: 'waiting',
        ...base,
        ...(record.wakeKey === undefined ? {} : { wakeKey: record.wakeKey }),
        ...(record.waitFireAt === undefined ? {} : { fireAt: record.waitFireAt }),
      };
    }
    return { status: record.status, ...base };
  }

  async cancel(input: WorkflowAgentStepCancelInput): Promise<boolean> {
    const lifecycle = await this.deps.executor.lifecycle(input.orgId);
    const record = await lifecycle.get(input.runId);
    if (record === null || RUN_TERMINAL_STATUSES.has(record.status)) {
      return false;
    }
    const reason = input.reason ?? 'workflow step cancelled';
    if (this.deps.cancelRun !== undefined) {
      await this.deps.cancelRun.cancel(input.orgId, input.runId, reason);
    } else {
      await this.deps.executor.cancel(input.orgId, input.runId, reason);
    }
    return true;
  }

  async awaitResult(
    input: WorkflowAgentStepInspectInput,
    opts: { pollMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<WorkflowAgentStepState> {
    const pollMs = opts.pollMs ?? 1_000;
    const deadline =
      opts.timeoutMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + opts.timeoutMs;
    const sleep =
      this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (;;) {
      const state = await this.inspect(input);
      if (
        state.status === 'completed' ||
        state.status === 'failed' ||
        state.status === 'cancelled' ||
        state.status === 'needs_input' ||
        state.status === 'waiting'
      ) {
        return state;
      }
      if (opts.signal?.aborted || Date.now() >= deadline) {
        return state;
      }
      await sleep(pollMs);
    }
  }

  private async admitStep(
    request: WorkflowAgentStepStartRequest,
    agent: AgentRecord,
    threadId: string,
    runId: string,
  ): Promise<WorkflowAgentStepState | null> {
    const admission = this.deps.admission;
    if (admission === undefined) {
      return null;
    }
    const admissionRequest: AgentStepAdmissionRequest = {
      orgId: request.orgId,
      runId,
      workflowRunId: request.workflowRunId,
      stepPathKey: request.stepPathKey,
      attempt: request.attempt,
      retry: request.attempt > 1,
      agent: {
        id: agent.id,
        name: agent.name,
        config: agent.config,
        budgetUsdDaily: agent.budgetUsdDaily,
      },
      trigger: request.trigger ?? { kind: 'chat', id: threadId },
    };
    const decision = await admission.admit(admissionRequest);
    if (decision.kind === 'allowed') {
      return null;
    }
    if (decision.kind === 'queued') {
      return {
        status: 'deferred',
        threadId,
        runId,
        code: 'capacity_queued',
        reason: decision.reason,
        ...(decision.scope === undefined &&
        decision.limit === undefined &&
        decision.usage === undefined &&
        decision.position === undefined
          ? {}
          : {
              details: {
                ...(decision.scope === undefined ? {} : { scope: decision.scope }),
                ...(decision.limit === undefined ? {} : { limit: decision.limit }),
                ...(decision.usage === undefined ? {} : { usage: decision.usage }),
                ...(decision.position === undefined ? {} : { position: decision.position }),
              },
            }),
        usage: { ...EMPTY_USAGE },
      };
    }
    return {
      status: 'failed',
      threadId,
      runId,
      error: {
        code: decision.code,
        message: decision.message,
        ...(decision.details === undefined ? {} : { details: decision.details }),
      },
      usage: { ...EMPTY_USAGE },
    };
  }

  private async ensureHiddenThread(
    request: WorkflowAgentStepStartRequest,
    agent: AgentRecord,
    threadId: string,
  ): Promise<ThreadRecord> {
    const existing = await this.deps.threads.findById(request.orgId, threadId);
    if (existing !== undefined) {
      if (!isHiddenThreadKind(existing.kind)) {
        throw Object.assign(
          new Error(`thread ${threadId} exists but is not a hidden workflow thread`),
          { code: 'workflow_thread_conflict' },
        );
      }
      return existing;
    }
    let actor = await this.deps.actors.findByRef(request.orgId, 'agent', agent.id);
    if (actor === null) {
      actor = await this.deps.actors.create({
        orgId: request.orgId,
        kind: 'agent',
        refId: agent.id,
        displayName: agent.name,
        handle: null,
        avatar: null,
        color: null,
        status: 'active',
        listed: true,
      });
    }
    const now = new Date().toISOString();
    const metadata: Record<string, unknown> = {
      hidden: true,
      workflow: {
        runId: request.workflowRunId,
        stepPathKey: request.stepPathKey,
        attempt: request.attempt,
        agentId: agent.id,
      },
      workflowStep: {
        ...(request.capabilities ?? {}),
        ...(request.permissions === undefined ? {} : { permissions: request.permissions }),
      },
      ...(request.modeId === undefined ? {} : { runMode: request.modeId }),
    };
    const created = await this.deps.threads.insert({
      id: threadId,
      orgId: request.orgId,
      title: `Workflow step ${request.stepPathKey}#${request.attempt}`,
      kind: WORKFLOW_THREAD_KIND as unknown as ThreadRecord['kind'],
      visibility: 'members',
      autoReplyAgentId: agent.id,
      policy: hiddenThreadPolicy(),
      lastThreadSeq: 0,
      conversationCount: 0,
      parentThreadId: null,
      forkAt: null,
      inheritedEventCount: 0,
      metadata,
      runProfileId: null,
      workspaceRef: request.workspaceRef ?? null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await this.deps.members.ensure({
      orgId: request.orgId,
      threadId,
      actorId: actor.id,
      role: 'member',
      joinedAt: now,
    });
    return created;
  }
}

export function createWorkflowAgentStepRunner(
  deps: WorkflowAgentStepRunnerDeps,
): WorkflowAgentStepRunner {
  return new WorkflowAgentStepRunner(deps);
}
