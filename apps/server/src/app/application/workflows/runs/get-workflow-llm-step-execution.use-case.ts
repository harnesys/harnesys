import { Injectable } from '@harnesys/brix';
import {
  type GetWorkflowLlmStepExecutionResponse,
  type LlmNode,
  type WorkflowLlmCall,
  type WorkflowSpec,
} from '@harnesys/contracts';
import { collectWorkflowNodes } from '../../../domain/workflow/definition/workflow-spec-graph.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import {
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
  WorkflowStepNotFoundException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowAttemptRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { llmTraceOfEvents } from './llm-step-trace.reader.ts';

export interface GetWorkflowLlmStepExecutionInput {
  orgId: string;
  runId: string;
  pathKey: string;
  attempt: number;
}

interface LlmExecutionUsage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

function nodeIdFromPathKey(pathKey: string): string | undefined {
  const segment = pathKey.split('/').pop() ?? '';
  const withoutIndex = segment.split('[')[0] ?? '';
  const separator = withoutIndex.lastIndexOf(':');
  if (separator <= 0 || separator === withoutIndex.length - 1) {
    return undefined;
  }
  return withoutIndex.slice(separator + 1);
}

function llmNodeOf(spec: WorkflowSpec, nodeId: string): LlmNode | undefined {
  return collectWorkflowNodes(spec.graph).find(
    (node): node is LlmNode => node.id === nodeId && node.type === 'llm',
  );
}

function usageOf(
  attempt: WorkflowAttemptRecord | undefined,
  llmCalls: readonly WorkflowLlmCall[],
): LlmExecutionUsage {
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let callCostUsd = 0;
  for (const call of llmCalls) {
    inputTokens += call.promptTokens;
    outputTokens += call.outputTokens;
    cacheReadTokens += call.cacheReadTokens;
    cacheWriteTokens += call.cacheWriteTokens;
    callCostUsd += call.costUsd ?? 0;
  }
  if (attempt !== undefined && llmCalls.length === 0) {
    inputTokens = Math.max(0, Math.round(attempt.tokens));
    cacheReadTokens = Math.max(0, Math.round(attempt.cacheReadTokens));
    cacheWriteTokens = Math.max(0, Math.round(attempt.cacheWriteTokens));
  }
  const attemptCostUsd = attempt?.costUsd ?? 0;
  return {
    modelCalls: llmCalls.length,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    costUsd: attemptCostUsd > 0 ? attemptCostUsd : callCostUsd,
  };
}

function modelOf(model: string, effort: string | null) {
  const slash = model.indexOf('/');
  return {
    provider: slash > 0 ? model.slice(0, slash) : null,
    model: slash > 0 ? model.slice(slash + 1) : model,
    effort,
  };
}

@Injectable()
export class GetWorkflowLlmStepExecutionUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly events: WorkflowEventRepositoryPort,
  ) {}

  async execute(
    input: GetWorkflowLlmStepExecutionInput,
  ): Promise<GetWorkflowLlmStepExecutionResponse> {
    const target = await this.loadTarget(input);
    const attemptRecord = await this.attemptOf(input, target.step);
    const events = await this.events.list(input.runId, input.orgId);
    const trace = llmTraceOfEvents(events, input.pathKey, input.attempt);
    const llmCalls = trace.llmCalls;
    const toolCalls = trace.toolCalls;
    const usage = usageOf(attemptRecord, llmCalls);
    const firstCall = llmCalls[0];
    const finalCall = [...llmCalls].reverse().find((call) => call.status === 'completed');
    const renderedPrompt = typeof target.step?.input === 'string' ? target.step.input : null;
    return {
      runId: target.run.id,
      pathKey: input.pathKey,
      attempt: input.attempt,
      nodeId: target.node.id,
      status: attemptRecord?.status ?? null,
      prompt: renderedPrompt ?? target.node.prompt,
      finalText: finalCall?.text ?? null,
      model:
        firstCall?.model === null || firstCall?.model === undefined
          ? null
          : modelOf(firstCall.model, target.node.effort ?? null),
      usage,
      llmCalls,
      toolCalls,
    };
  }

  private async loadTarget(input: GetWorkflowLlmStepExecutionInput) {
    if (!Number.isInteger(input.attempt) || input.attempt <= 0) {
      throw new WorkflowRunValidationException('workflow step attempt must be a positive integer', {
        attempt: input.attempt,
      });
    }
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    const version = await this.definitions.resolveVersion(
      input.orgId,
      run.definitionId,
      run.versionId,
    );
    const step = await this.steps.find(input.runId, input.pathKey, input.orgId);
    const nodeId = step?.nodeId ?? nodeIdFromPathKey(input.pathKey);
    const node =
      nodeId === undefined || version === undefined ? undefined : llmNodeOf(version.spec, nodeId);
    if (node === undefined) {
      throw new WorkflowStepNotFoundException(input.pathKey, {
        ...(nodeId === undefined ? {} : { nodeId }),
      });
    }
    if (node.type !== 'llm') {
      throw new WorkflowRunValidationException(
        `workflow step "${input.pathKey}" is not an llm step`,
        { pathKey: input.pathKey, nodeId: node.id, nodeType: node.type },
      );
    }
    return { run, step: step ?? undefined, node };
  }

  private async attemptOf(
    input: GetWorkflowLlmStepExecutionInput,
    step: { id: string } | undefined,
  ): Promise<WorkflowAttemptRecord | undefined> {
    if (step === undefined) {
      return undefined;
    }
    const attempts = await this.steps.listAttempts(step.id, input.orgId);
    return attempts.find((entry) => entry.attempt === input.attempt);
  }
}
