import {
  WORKFLOW_LLM_DEFAULT_TOOL_STEPS,
  type WorkflowJsonSchema,
  type WorkflowLlmTraceUsage,
} from '@harnesys/contracts';
import type { PackRegistryPort } from '../../../../domain/capabilities/pack-registry.port.ts';
import type { ModelGateFactoryPort } from '../../../../domain/model-quota/model-gate.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import { measuredCall } from '../../../../domain/usage/measured-call.ts';
import type {
  ModelCallEntry,
  ModelCallRecorder,
} from '../../../../domain/usage/model-call-ledger.port.ts';
import type { WorkflowToolExecutorPort } from '../../../../domain/workflow/run/workflow-integration.port.ts';
import {
  WorkflowLlmStepError,
  type WorkflowLlmStepOutput,
  WorkflowLlmStepPort,
  type WorkflowLlmStepRequest,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';
import {
  type CompletedChunk,
  type LlmModelCallInput,
  type ToolLoopMessage,
} from './workflow-llm-call.ts';
import { callLlmWithTrace } from './workflow-llm-call-trace.ts';
import { resolveLlmErrorCost, resolveLlmOutputCost } from './workflow-llm-cost.ts';
import {
  assertNotTruncatedOutput,
  combineSignals,
  llmUsageOfError,
  translateLlmError,
} from './workflow-llm-errors.ts';
import { WorkflowLlmModelResolver } from './workflow-llm-model.ts';
import { llmOutputOf } from './workflow-llm-output.ts';
import { emitUnexecutedLlmTools, runLlmTool } from './workflow-llm-tool-runner.ts';
import { toolDefinitionsOf } from './workflow-llm-tools.ts';
import {
  addCallUsage,
  createUsageAccumulator,
  rawUsageOfOutput,
  type UsageAccumulator,
  withAccumulatedLlmUsage,
} from './workflow-llm-usage.ts';

const WORKFLOW_LLM_PURPOSE = 'workflow.llm' as const;

type LlmLoopInput = Pick<
  LlmModelCallInput,
  'request' | 'binding' | 'names' | 'registry' | 'gate' | 'signal'
>;

export interface WorkflowLlmStepAdapterDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets: SecretStorePort;
  packs: PackRegistryPort;
  tools: WorkflowToolExecutorPort;
  record: (orgId: string, entry: ModelCallEntry) => Promise<void>;
  resolveCost?: (
    orgId: string,
    input: { model: string; modelId: string | null; usage: unknown },
  ) => Promise<{ costUsd: number }>;
  defaultModelId?: (orgId: string) => Promise<string | undefined> | string | undefined;
  gateFactory?: ModelGateFactoryPort;
}

function objectSchemaOf(
  schema: WorkflowJsonSchema | undefined,
): Record<string, unknown> | undefined {
  if (schema === undefined || typeof schema === 'boolean') {
    return undefined;
  }
  return schema;
}

export class WorkflowLlmStepAdapter extends WorkflowLlmStepPort {
  private readonly modelsResolver: WorkflowLlmModelResolver;

  constructor(private readonly deps: WorkflowLlmStepAdapterDeps) {
    super();
    this.modelsResolver = new WorkflowLlmModelResolver({
      providers: deps.providers,
      models: deps.models,
      secrets: deps.secrets,
      ...(deps.defaultModelId === undefined ? {} : { defaultModelId: deps.defaultModelId }),
    });
  }

  override async run(request: WorkflowLlmStepRequest): Promise<WorkflowLlmStepOutput> {
    const binding = await this.modelsResolver.bindingOf(request);
    const { names, registry } = toolDefinitionsOf(request, this.deps.packs);
    const gate = this.deps.gateFactory?.forOrg(request.orgId);
    const timeoutMs = request.timeoutMs;
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    }
    const signal = combineSignals(
      request.signal,
      timeoutMs === undefined ? undefined : controller.signal,
    );
    const record: ModelCallRecorder = (entry) => this.deps.record(request.orgId, entry);
    try {
      return await measuredCall(
        record,
        {
          kind: 'chat',
          purpose: WORKFLOW_LLM_PURPOSE,
          model: binding.model.name,
          modelId: binding.model.id ?? null,
          agentId: null,
          threadId: request.threadId ?? null,
          runId: request.workflowRunId ?? request.runId ?? null,
        },
        async () => {
          try {
            const result = await this.loop({ request, binding, names, registry, gate, signal });
            return await resolveLlmOutputCost(this.deps, request, binding, result);
          } catch (error) {
            await resolveLlmErrorCost(this.deps, request, binding, error);
            translateLlmError(request, error, timedOut, timeoutMs);
          }
        },
        (output) => rawUsageOfOutput(output.usage),
        (error) => {
          const errorUsage = llmUsageOfError(error);
          return errorUsage === undefined ? undefined : rawUsageOfOutput(errorUsage);
        },
      );
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private async loop(input: LlmLoopInput): Promise<WorkflowLlmStepOutput> {
    const { request, binding, names, registry, gate, signal } = input;
    const outputSchema = objectSchemaOf(request.outputSchema);
    const maxSteps = Math.max(1, request.maxToolSteps ?? WORKFLOW_LLM_DEFAULT_TOOL_STEPS);
    const maxCalls = names.length === 0 ? 1 : maxSteps;
    const messages: ToolLoopMessage[] = [{ role: 'user', content: request.prompt }];
    const usage = createUsageAccumulator();
    let toolCalls = 0;
    for (let step = 0; step < maxCalls; step += 1) {
      signal?.throwIfAborted();
      const { completed, callUsage } = await this.tracedCall(
        {
          request,
          binding,
          names,
          registry,
          gate,
          signal,
          messages,
          callIndex: step,
          ...(outputSchema === undefined ? {} : { outputSchema }),
        },
        usage,
      );
      addCallUsage(usage, callUsage);
      this.checkTruncation(request, completed, usage);
      const calls = completed.toolCalls ?? [];
      if (calls.length === 0) {
        return llmOutputOf(binding, completed, usage, toolCalls);
      }
      if (step === maxCalls - 1) {
        const reason = `llm "${request.nodeId}" did not produce a final answer within ${maxCalls} model call${maxCalls === 1 ? '' : 's'}`;
        await emitUnexecutedLlmTools({
          request,
          calls,
          callIndex: step,
          reason: `${reason}; increase maxToolSteps or reduce tool use`,
        });
        throw withAccumulatedLlmUsage(
          new WorkflowLlmStepError(
            'llm_failed',
            `${reason}; increase maxToolSteps or reduce tool use`,
            {
              nodeId: request.nodeId,
              maxToolSteps: maxSteps,
              toolCalls: toolCalls + calls.length,
            },
          ),
          usage,
        );
      }
      toolCalls += calls.length;
      messages.push(
        ...(await this.tracedToolRound({
          request,
          completed,
          calls,
          signal,
          callIndex: step,
          usage,
        })),
      );
    }
    throw withAccumulatedLlmUsage(
      new WorkflowLlmStepError(
        'llm_failed',
        `llm "${request.nodeId}" did not produce a final answer`,
        { nodeId: request.nodeId },
      ),
      usage,
    );
  }

  private async tracedCall(
    input: LlmModelCallInput & { callIndex: number },
    usage: UsageAccumulator,
  ): Promise<{ completed: CompletedChunk; callUsage: WorkflowLlmTraceUsage }> {
    try {
      return await callLlmWithTrace(this.deps.resolveCost, input);
    } catch (error) {
      throw withAccumulatedLlmUsage(error, usage);
    }
  }

  private checkTruncation(
    request: WorkflowLlmStepRequest,
    completed: CompletedChunk,
    usage: UsageAccumulator,
  ): void {
    try {
      assertNotTruncatedOutput(request, completed);
    } catch (error) {
      throw withAccumulatedLlmUsage(error, usage);
    }
  }

  private async tracedToolRound(input: {
    request: WorkflowLlmStepRequest;
    completed: CompletedChunk;
    calls: Array<{ name: string; args: unknown; id: string }>;
    signal: AbortSignal | undefined;
    callIndex: number;
    usage: UsageAccumulator;
  }): Promise<ToolLoopMessage[]> {
    const { request, completed, calls, signal, callIndex, usage } = input;
    try {
      return await this.toolRound(request, completed, calls, signal, callIndex);
    } catch (error) {
      throw withAccumulatedLlmUsage(error, usage);
    }
  }

  private async toolRound(
    request: WorkflowLlmStepRequest,
    completed: CompletedChunk,
    calls: Array<{ name: string; args: unknown; id: string }>,
    signal: AbortSignal | undefined,
    callIndex: number,
  ): Promise<ToolLoopMessage[]> {
    const messages: ToolLoopMessage[] = [
      {
        role: 'assistant',
        content: completed.text ?? '',
        ...(completed.reasoning === undefined ? {} : { reasoning: completed.reasoning }),
        toolCalls: calls,
      },
    ];
    for (const call of calls) {
      const content = await runLlmTool({
        request,
        tools: this.deps.tools,
        call,
        callIndex,
        signal,
      });
      messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
    }
    return messages;
  }
}
