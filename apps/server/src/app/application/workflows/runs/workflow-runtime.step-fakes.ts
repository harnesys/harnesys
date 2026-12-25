import type {
  DecisionQuestion,
  DecisionQuestionId,
  DecisionQuestions,
  WorkflowDecisionAnswer,
  WorkflowDecisionOutput,
  WorkflowJsonSchema,
} from '@harnesys/contracts';
import {
  WorkflowAgentStepPort,
  type WorkflowAgentStepStartOutcome,
  type WorkflowAgentStepStartRequest,
  type WorkflowAgentStepState,
} from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';
import {
  WorkflowDecisionStepPort,
  type WorkflowDecisionStepRequest,
} from '../../../domain/workflow/run/workflow-decision.port.ts';
import {
  type WorkflowLlmStepOutput,
  WorkflowLlmStepPort,
  type WorkflowLlmStepRequest,
} from '../../../domain/workflow/run/workflow-llm.port.ts';
import type {
  WorkflowScriptRunInput,
  WorkflowScriptRunOutcome,
} from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowScriptExecutorPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import type {
  WorkflowWaitEventPollResult,
  WorkflowWaitEventStartInput,
} from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';

type WorkflowAgentStepStatus = WorkflowAgentStepState extends { status: infer Status }
  ? Status
  : never;

export function agentState(
  status: WorkflowAgentStepStatus,
  input: Partial<WorkflowAgentStepState> & Record<string, unknown> = {},
): WorkflowAgentStepState {
  const base = {
    threadId: `thread-${String(input.runId ?? 'run')}`,
    runId: String(input.runId ?? 'run'),
    usage: {
      modelCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
    },
  };
  return { ...base, ...input, status } as WorkflowAgentStepState;
}

export class FakeAgentSteps extends WorkflowAgentStepPort {
  requests: WorkflowAgentStepStartRequest[] = [];
  cancels: Array<{ orgId: string; threadId: string; runId: string }> = [];
  private readonly states = new Map<string, WorkflowAgentStepState>();
  onStart: ((request: WorkflowAgentStepStartRequest) => WorkflowAgentStepState) | null = null;
  onInspect:
    | ((input: { runId: string; threadId?: string }) => WorkflowAgentStepState | undefined)
    | null = null;
  defaultOutput: unknown = { ok: true };

  setState(runId: string, state: WorkflowAgentStepState): void {
    this.states.set(runId, state);
  }

  override async start(
    request: WorkflowAgentStepStartRequest,
  ): Promise<WorkflowAgentStepStartOutcome> {
    this.requests.push(request);
    const fallbackRunId = `agent-run-${request.workflowRunId}-${request.attempt}`;
    const fallbackThreadId = `thread-${request.workflowRunId}-${request.attempt}`;
    const state =
      this.onStart?.(request) ??
      agentState('completed', {
        threadId: fallbackThreadId,
        runId: fallbackRunId,
        output: this.defaultOutput,
      });
    const runId = state.runId || fallbackRunId;
    const threadId = state.threadId || fallbackThreadId;
    const normalized = { ...state, threadId, runId };
    this.states.set(runId, normalized);
    return { threadId, runId, state: normalized };
  }

  override async inspect(input: {
    orgId: string;
    runId: string;
    threadId?: string;
    outputSchema?: WorkflowJsonSchema;
  }): Promise<WorkflowAgentStepState> {
    if (this.onInspect !== null) {
      const override = this.onInspect({
        runId: input.runId,
        ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
      });
      if (override !== undefined) {
        this.states.set(input.runId, override);
        return override;
      }
    }
    return (
      this.states.get(input.runId) ??
      agentState('unknown', { runId: input.runId, threadId: input.threadId ?? '' })
    );
  }

  override async cancel(input: {
    orgId: string;
    threadId: string;
    runId: string;
  }): Promise<boolean> {
    this.cancels.push({ orgId: input.orgId, threadId: input.threadId, runId: input.runId });
    return true;
  }
}

function defaultDecisionAnswer(question: DecisionQuestion): WorkflowDecisionAnswer {
  switch (question.type) {
    case 'boolean':
      return { type: 'boolean', probability: 0.5 };
    case 'choice':
      return { type: 'choice', choice: Object.keys(question.criteria)[0] ?? 'option' };
    case 'score':
      return { type: 'score', score: 0 };
    case 'box':
      return { type: 'box', box: { top: 0.1, bottom: 0.9, left: 0.1, right: 0.9 } };
  }
}

export function defaultDecisionOutput(request: {
  questions: DecisionQuestions;
  model?: { provider: string; model: string };
}): WorkflowDecisionOutput {
  const answers: Record<DecisionQuestionId, WorkflowDecisionAnswer> = {};
  const confidence: Record<DecisionQuestionId, number> = {};
  for (const [questionId, question] of Object.entries(request.questions)) {
    answers[questionId] = defaultDecisionAnswer(question);
    confidence[questionId] = 0.5;
  }
  return {
    answers,
    confidence,
    legend: {},
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, cost: 0 },
    warnings: [],
    modelId: 'fake-decision-model-id',
    model: request.model ?? { provider: 'fake-provider', model: 'fake-decision' },
  };
}

export class FakeDecisionSteps extends WorkflowDecisionStepPort {
  requests: WorkflowDecisionStepRequest[] = [];
  onEvaluate:
    | ((
        request: WorkflowDecisionStepRequest,
      ) => WorkflowDecisionOutput | Promise<WorkflowDecisionOutput>)
    | null = null;

  override async evaluate(request: WorkflowDecisionStepRequest): Promise<WorkflowDecisionOutput> {
    this.requests.push(request);
    if (this.onEvaluate !== null) {
      return await this.onEvaluate(request);
    }
    return defaultDecisionOutput(request);
  }
}

export class FakeScriptExecutor extends WorkflowScriptExecutorPort {
  preflightResult:
    | { ok: true }
    | { ok: false; message: string; details?: Record<string, unknown> } = { ok: true };
  executes: WorkflowScriptRunInput[] = [];
  cancels: Array<{ orgId: string; runId: string; stepPathKey: string; scriptRunId?: string }> = [];
  onExecute:
    | ((
        input: WorkflowScriptRunInput,
      ) => WorkflowScriptRunOutcome | Promise<WorkflowScriptRunOutcome>)
    | null = null;

  override async preflight(): Promise<
    { ok: true } | { ok: false; message: string; details?: Record<string, unknown> }
  > {
    return this.preflightResult;
  }

  override async execute(input: WorkflowScriptRunInput): Promise<WorkflowScriptRunOutcome> {
    this.executes.push(input);
    if (this.onExecute !== null) {
      return await this.onExecute(input);
    }
    return {
      status: 'ok',
      exitCode: 0,
      stdout: JSON.stringify({ echoed: JSON.parse(input.stdin) as unknown }),
      stderr: '',
      durationMs: 1,
    };
  }

  override async cancel(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
    scriptRunId?: string;
  }): Promise<void> {
    this.cancels.push(input);
  }
}

export class FakeWaitEvents extends WorkflowWaitEventPort {
  readonly cancels: Array<{ orgId: string; runId: string; stepPathKey: string }> = [];
  private readonly waits = new Map<
    string,
    {
      startedAtMs: number;
      timeoutMs: number;
      matched?: unknown;
      matchedFlag?: boolean;
      timedOut?: boolean;
    }
  >();

  private key(orgId: string, runId: string, stepPathKey: string): string {
    return `${orgId}:${runId}:${stepPathKey}`;
  }

  match(orgId: string, runId: string, stepPathKey: string, payload: unknown): void {
    const entry = this.waits.get(this.key(orgId, runId, stepPathKey));
    if (entry !== undefined) {
      entry.matched = payload;
      entry.matchedFlag = true;
    }
  }

  expire(orgId: string, runId: string, stepPathKey: string): void {
    const entry = this.waits.get(this.key(orgId, runId, stepPathKey));
    if (entry !== undefined) {
      entry.timedOut = true;
    }
  }

  override async start(input: WorkflowWaitEventStartInput): Promise<void> {
    const key = this.key(input.orgId, input.runId, input.stepPathKey);
    if (!this.waits.has(key)) {
      this.waits.set(key, {
        startedAtMs: Date.parse(input.startedAt),
        timeoutMs: input.timeoutMs,
      });
    }
  }

  override async poll(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
  }): Promise<WorkflowWaitEventPollResult> {
    const entry = this.waits.get(this.key(input.orgId, input.runId, input.stepPathKey));
    if (entry === undefined) {
      return { status: 'pending' };
    }
    if (entry.matchedFlag === true) {
      this.waits.delete(this.key(input.orgId, input.runId, input.stepPathKey));
      return { status: 'matched', payload: entry.matched };
    }
    if (entry.timedOut === true) {
      this.waits.delete(this.key(input.orgId, input.runId, input.stepPathKey));
      return { status: 'timeout' };
    }
    return { status: 'pending' };
  }

  override async cancel(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
  }): Promise<void> {
    this.cancels.push(input);
    this.waits.delete(this.key(input.orgId, input.runId, input.stepPathKey));
  }
}

export class MemoryArtifactStore extends WorkflowArtifactStorePort {
  readonly files = new Map<string, Uint8Array>();

  override async write(input: {
    orgId: string;
    runId: string;
    artifactId: string;
    contentType: string;
    bytes: Uint8Array;
  }): Promise<{ storageRef: string }> {
    const storageRef = `workflows/artifacts/${input.artifactId}`;
    this.files.set(`${input.orgId}:${storageRef}`, input.bytes);
    return { storageRef };
  }

  override async read(orgId: string, storageRef: string): Promise<Uint8Array | undefined> {
    return this.files.get(`${orgId}:${storageRef}`);
  }

  override async delete(orgId: string, storageRef: string): Promise<void> {
    this.files.delete(`${orgId}:${storageRef}`);
  }
}

export function defaultLlmOutput(request: {
  text?: string;
  structured?: unknown;
  model?: { provider: string; model: string };
}): WorkflowLlmStepOutput {
  return {
    text: request.text ?? 'hello',
    ...(request.structured === undefined ? {} : { structured: request.structured }),
    model: request.model ?? { provider: 'fake-provider', model: 'fake-chat' },
    usage: {
      inputTokens: 1,
      outputTokens: 1,
      totalTokens: 2,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cost: 0,
    },
    toolCalls: 0,
  };
}

export class FakeLlmSteps extends WorkflowLlmStepPort {
  requests: WorkflowLlmStepRequest[] = [];
  onRun:
    | ((request: WorkflowLlmStepRequest) => WorkflowLlmStepOutput | Promise<WorkflowLlmStepOutput>)
    | null = null;
  defaultOutput: WorkflowLlmStepOutput = defaultLlmOutput({});

  override async run(request: WorkflowLlmStepRequest): Promise<WorkflowLlmStepOutput> {
    this.requests.push(request);
    return this.onRun?.(request) ?? this.defaultOutput;
  }
}
