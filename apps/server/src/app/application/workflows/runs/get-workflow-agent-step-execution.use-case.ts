import { Injectable } from '@harnesys/brix';
import type {
  AgentNode,
  GetWorkflowAgentStepExecutionResponse,
  WorkflowAgentExecutionAgent,
  WorkflowAgentLlmCall,
} from '@harnesys/contracts';
import type { RunEventStore, SessionEvent } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { packsFromConfig, toolsFromConfig } from '../../../domain/agent/agent-pack-config.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import {
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
  WorkflowStepNotFoundException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowAttemptRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import {
  agentNodeOf,
  baseModelFromConfig,
  disabledToolsOfMetadata,
  effectiveModelOf,
  effectivePermissionsOf,
  effectiveToolsOf,
  nodeIdFromPathKey,
  nonEmptyString,
} from './get-workflow-agent-step-execution.mapping.ts';
import {
  type AgentExecutionTranscript,
  transcriptFromEvents,
} from './get-workflow-agent-step-execution.transcript.ts';

export type { AgentExecutionTranscript };
export { transcriptFromEvents };

export interface GetWorkflowAgentStepExecutionInput {
  orgId: string;
  runId: string;
  pathKey: string;
  attempt: number;
}

interface AgentStepExecutionUsage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

@Injectable()
export class GetWorkflowAgentStepExecutionUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly agents: AgentRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
  ) {}

  async execute(
    input: GetWorkflowAgentStepExecutionInput,
  ): Promise<GetWorkflowAgentStepExecutionResponse> {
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
    const node = agentNodeOf(version, nodeId);
    if (node === undefined) {
      throw new WorkflowStepNotFoundException(input.pathKey, {
        ...(nodeId === undefined ? {} : { nodeId }),
      });
    }
    if (node.type !== 'agent') {
      throw new WorkflowRunValidationException(
        `workflow step "${input.pathKey}" is not an agent step`,
        { pathKey: input.pathKey, nodeId: node.id, nodeType: node.type },
      );
    }
    let attemptRecord: WorkflowAttemptRecord | undefined;
    if (step !== undefined) {
      const attempts = await this.steps.listAttempts(step.id, input.orgId);
      attemptRecord = attempts.find((entry) => entry.attempt === input.attempt);
    }
    const threadId = attemptRecord?.childThreadId ?? null;
    const childRunId = attemptRecord?.childRunId ?? null;
    const thread =
      threadId === null ? undefined : await this.threads.findById(input.orgId, threadId);
    const disabledTools = new Set(disabledToolsOfMetadata(thread?.metadata));
    let events: SessionEvent[] = [];
    if (childRunId !== null) {
      const eventStore = await this.executor.events(input.orgId);
      events = await this.agentStepEvents(eventStore, threadId, childRunId);
    }
    const transcript = transcriptFromEvents(events);
    const agent = await this.agents.findById(input.orgId, node.agentId);
    const info = this.agentInfoOf(node, agent, disabledTools);
    const usage = this.usageOf(attemptRecord, transcript.llmCalls);
    return {
      runId: run.id,
      pathKey: input.pathKey,
      attempt: input.attempt,
      agent: info,
      usage,
      transcript: {
        threadId,
        childRunId,
        status: attemptRecord?.status ?? null,
        userPrompt: transcript.userPrompt,
        finalText: transcript.finalText,
      },
      llmCalls: transcript.llmCalls,
      toolCalls: transcript.toolCalls,
    };
  }

  private async agentStepEvents(
    eventStore: RunEventStore,
    threadId: string | null,
    childRunId: string,
  ): Promise<SessionEvent[]> {
    if (threadId !== null) {
      try {
        const threadEvents = await eventStore.listByThread(threadId);
        if (threadEvents.length > 0) {
          return threadEvents;
        }
      } catch {
        // Fall back to the initial child run when thread event listing is unavailable.
      }
    }
    return await eventStore.listByRun(childRunId);
  }

  private agentInfoOf(
    node: AgentNode,
    agent: AgentRecord | undefined,
    disabledTools: ReadonlySet<string>,
  ): WorkflowAgentExecutionAgent {
    const found = agent !== undefined;
    const declaredRaw = agent === undefined ? undefined : toolsFromConfig(agent.config);
    const declaredTools = declaredRaw ?? [];
    const nodeTools = node.tools === undefined ? null : [...node.tools];
    const baseModel = agent === undefined ? null : baseModelFromConfig(agent.config);
    const packs = agent === undefined ? [] : Object.keys(packsFromConfig(agent.config));
    const color = agent !== undefined ? nonEmptyString(agent.config.color) : null;
    return {
      id: node.agentId,
      found,
      name: agent?.name ?? null,
      role: agent?.role ?? null,
      color,
      model: baseModel,
      effectiveModel: effectiveModelOf(baseModel, node),
      declaredTools: [...declaredTools],
      nodeTools,
      effectiveTools: effectiveToolsOf(declaredRaw, found, node, disabledTools),
      packs,
      permissions: effectivePermissionsOf(agent, node),
    };
  }

  private usageOf(
    attempt: WorkflowAttemptRecord | undefined,
    llmCalls: readonly WorkflowAgentLlmCall[],
  ): AgentStepExecutionUsage {
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let llmCostUsd = 0;
    for (const call of llmCalls) {
      inputTokens += call.promptTokens;
      outputTokens += call.outputTokens;
      cacheReadTokens += call.cacheReadTokens;
      cacheWriteTokens += call.cacheWriteTokens;
      llmCostUsd += call.costUsd ?? 0;
    }
    if (attempt !== undefined && llmCalls.length === 0) {
      inputTokens = Math.max(0, Math.round(attempt.tokens));
      cacheReadTokens = Math.max(0, Math.round(attempt.cacheReadTokens));
      cacheWriteTokens = Math.max(0, Math.round(attempt.cacheWriteTokens));
    }
    const attemptCostUsd = attempt?.costUsd ?? 0;
    const costUsd = attemptCostUsd > 0 ? attemptCostUsd : llmCostUsd;
    return {
      modelCalls: llmCalls.length,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      costUsd,
    };
  }
}
