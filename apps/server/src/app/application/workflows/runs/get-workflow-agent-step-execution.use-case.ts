import { Injectable } from '@harnesys/brix';
import type {
  AgentNode,
  GetWorkflowAgentStepExecutionResponse,
  WorkflowAgentExecutionAgent,
  WorkflowAgentExecutionModel,
  WorkflowAgentLlmCall,
  WorkflowAgentToolCall,
  WorkflowNode,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { packsFromConfig, toolsFromConfig } from '../../../domain/agent/agent-pack-config.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { WorkflowAttemptRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { collectWorkflowNodes } from '../../../domain/workflow/definition/workflow-spec-graph.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import {
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
  WorkflowStepNotFoundException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';

export interface GetWorkflowAgentStepExecutionInput {
  orgId: string;
  runId: string;
  pathKey: string;
  attempt: number;
}

interface AgentExecutionTranscript {
  userPrompt: string | null;
  finalText: string | null;
  llmCalls: WorkflowAgentLlmCall[];
  toolCalls: WorkflowAgentToolCall[];
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function nonNegativeInt(value: unknown): number {
  const num = finiteNumber(value);
  return num === undefined ? 0 : Math.max(0, Math.round(num));
}

function nullableNumber(value: unknown): number | null {
  return finiteNumber(value) ?? null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function modelOfNode(value: unknown): WorkflowAgentExecutionModel | null {
  if (!isRecord(value)) {
    return null;
  }
  const raw = value.model;
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    const slash = trimmed.indexOf('/');
    if (slash > 0 && slash < trimmed.length - 1) {
      return {
        provider: trimmed.slice(0, slash),
        model: trimmed.slice(slash + 1),
        effort: null,
      };
    }
    return { provider: null, model: trimmed, effort: null };
  }
  if (isRecord(raw)) {
    const provider = nonEmptyString(raw.provider);
    const model = nonEmptyString(raw.model);
    const effort = nonEmptyString(raw.effort);
    if (provider === null && model === null && effort === null) {
      return null;
    }
    return { provider, model, effort };
  }
  return null;
}

function graphNodeEntries(rawGraph: unknown): {
  primary: string | null;
  entries: Array<[string, unknown]>;
} {
  if (!isRecord(rawGraph)) {
    return { primary: null, entries: [] };
  }
  const primary = nonEmptyString(rawGraph.primary);
  const nodes = rawGraph.nodes;
  if (Array.isArray(nodes)) {
    return {
      primary,
      entries: nodes.map((node, index) => {
        const id =
          isRecord(node) && typeof node.id === 'string' && node.id ? node.id : String(index);
        return [id, node];
      }),
    };
  }
  if (isRecord(nodes)) {
    return { primary, entries: Object.entries(nodes) };
  }
  return { primary, entries: [] };
}

function baseModelFromConfig(config: Record<string, unknown>): WorkflowAgentExecutionModel | null {
  const graph = graphNodeEntries(config.graphJson);
  const byId = new Map(graph.entries);
  if (graph.primary !== null) {
    const fromPrimary = modelOfNode(byId.get(graph.primary));
    if (fromPrimary !== null) {
      return fromPrimary;
    }
  }
  const fromThink = modelOfNode(byId.get('think'));
  if (fromThink !== null) {
    return fromThink;
  }
  for (const [, node] of graph.entries) {
    if (isRecord(node) && node.type === 'llm:generate') {
      const ref = modelOfNode(node);
      if (ref !== null) {
        return ref;
      }
    }
  }
  for (const [, node] of graph.entries) {
    const ref = modelOfNode(node);
    if (ref !== null) {
      return ref;
    }
  }
  return null;
}

function effectiveModelOf(
  base: WorkflowAgentExecutionModel | null,
  node: AgentNode,
): WorkflowAgentExecutionModel | null {
  let provider = base?.provider ?? null;
  let model = base?.model ?? null;
  let effort = base?.effort ?? null;
  if (typeof node.model === 'string' && node.model.length > 0) {
    const slash = node.model.indexOf('/');
    if (slash > 0 && slash < node.model.length - 1) {
      provider = node.model.slice(0, slash);
      model = node.model.slice(slash + 1);
    } else {
      model = node.model;
    }
  }
  effort = node.effort ?? effort;
  if (provider === null && model === null && effort === null) {
    return null;
  }
  return { provider, model, effort };
}

function permissionRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, gate] of Object.entries(value)) {
    if (typeof gate === 'string') {
      out[key] = gate;
    }
  }
  return out;
}

function effectivePermissionsOf(
  agent: AgentRecord | undefined,
  node: AgentNode,
): Record<string, string> {
  const out: Record<string, string> = agent
    ? permissionRecord(agent.config.permissionsJson ?? agent.config.permissions)
    : {};
  for (const key of node.permissions?.allow ?? []) {
    out[key] = 'allow';
  }
  for (const key of node.permissions?.deny ?? []) {
    out[key] = 'deny';
  }
  return out;
}

function effectiveToolsOf(
  declaredRaw: string[] | undefined,
  agentFound: boolean,
  node: AgentNode,
  disabledTools: ReadonlySet<string>,
): string[] {
  const nodeTools = node.tools;
  let base: string[];
  if (declaredRaw !== undefined) {
    base = declaredRaw;
  } else if (agentFound) {
    base = nodeTools ?? [];
  } else {
    base = [];
  }
  let effective = base;
  if (nodeTools !== undefined) {
    const allowed = new Set(nodeTools);
    effective = effective.filter((name) => allowed.has(name));
  }
  return effective.filter((name) => !disabledTools.has(name));
}

function agentNodeOf(version: { spec: WorkflowSpec } | undefined, nodeId: string | undefined) {
  if (version === undefined || nodeId === undefined || nodeId.length === 0) {
    return undefined;
  }
  return collectWorkflowNodes(version.spec.graph).find(
    (node): node is WorkflowNode => node.id === nodeId,
  );
}

function nodeIdFromPathKey(pathKey: string): string | undefined {
  const slash = pathKey.lastIndexOf('/');
  const segment = slash === -1 ? pathKey : pathKey.slice(slash + 1);
  if (!segment.startsWith('agent:')) {
    return undefined;
  }
  const nodeId = segment.slice('agent:'.length);
  return nodeId.length > 0 ? nodeId : undefined;
}

function disabledToolsOfMetadata(metadata: Record<string, unknown> | undefined): string[] {
  if (!isRecord(metadata)) {
    return [];
  }
  const workflowStep = metadata.workflowStep;
  if (!isRecord(workflowStep)) {
    return [];
  }
  const collect = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  const direct = collect(workflowStep.disabledTools);
  const nested = isRecord(workflowStep.capabilities)
    ? collect(workflowStep.capabilities.disabledTools)
    : [];
  return [...new Set([...direct, ...nested])];
}

function isoFromMs(value: unknown): string | null {
  const ms = finiteNumber(value);
  return ms === undefined ? null : new Date(ms).toISOString();
}

function userPromptOf(events: readonly SessionEvent[]): string | null {
  for (const event of events) {
    const rec = event as unknown as Record<string, unknown>;
    if (rec.type === 'user' && typeof rec.text === 'string') {
      return rec.text;
    }
  }
  return null;
}

function finalTextOf(events: readonly SessionEvent[]): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const rec = events[index] as unknown as Record<string, unknown> | undefined;
    if (!rec) {
      continue;
    }
    if (rec.type === 'run.completed' || rec.type === 'done' || rec.type === 'run.failed') {
      if (typeof rec.text === 'string' && rec.text.trim()) {
        return rec.text;
      }
      continue;
    }
    if (
      rec.type === 'model.usage' &&
      typeof rec.text === 'string' &&
      rec.text.trim() &&
      rec.finishReason !== 'tool-calls'
    ) {
      return rec.text;
    }
  }
  return null;
}

function llmCallsOf(events: readonly SessionEvent[]): WorkflowAgentLlmCall[] {
  const calls: WorkflowAgentLlmCall[] = [];
  for (const event of events) {
    const rec = event as unknown as Record<string, unknown>;
    if (rec.type !== 'model.usage') {
      continue;
    }
    const purpose = rec.purpose;
    if (typeof purpose === 'string' && (purpose === 'memory' || purpose.startsWith('memory.'))) {
      continue;
    }
    const usage = isRecord(rec.usage) ? rec.usage : {};
    const promptTokens = usage.promptTokens ?? usage.inputTokens ?? usage.input;
    const outputTokens = usage.generatedTokens ?? usage.outputTokens ?? usage.output;
    const cacheReadTokens = usage.cacheReadTokens ?? usage.cacheRead;
    const cacheWriteTokens = usage.cacheWriteTokens ?? usage.cacheWrite;
    const reasoningTokens = usage.reasoningTokens ?? usage.reasoning;
    calls.push({
      index: calls.length,
      model: nonEmptyString(usage.model) ?? nonEmptyString(rec.model),
      promptTokens: nonNegativeInt(promptTokens),
      outputTokens: nonNegativeInt(outputTokens),
      cacheReadTokens: nonNegativeInt(cacheReadTokens),
      cacheWriteTokens: nonNegativeInt(cacheWriteTokens),
      reasoningTokens: nonNegativeInt(reasoningTokens),
      durationMs: nullableNumber(usage.durationMs),
      costUsd: nullableNumber(rec.costUsd),
      finishReason: typeof rec.finishReason === 'string' ? rec.finishReason : null,
      text: typeof rec.text === 'string' ? rec.text : null,
      startedAt: typeof usage.startedAt === 'string' ? usage.startedAt : null,
    });
  }
  return calls;
}

const TOOL_PHASES = new Set(['streaming', 'requested', 'completed', 'failed', 'skipped']);
const TERMINAL_TOOL_PHASES = new Set(['completed', 'failed', 'skipped']);

interface ToolCallAccumulator {
  toolCallId: string;
  name: string;
  status: WorkflowAgentToolCall['status'];
  input: unknown;
  hasInput: boolean;
  output: unknown;
  hasOutput: boolean;
  error: string | null;
  sideEffect: string | null;
  at: string | null;
  startMs: number | null;
  endMs: number | null;
  terminal: boolean;
}

function toolCallsOf(events: readonly SessionEvent[]): WorkflowAgentToolCall[] {
  const entries = new Map<string, ToolCallAccumulator>();
  for (const event of events) {
    const rec = event as unknown as Record<string, unknown>;
    if (rec.type !== 'tool') {
      continue;
    }
    const phase = typeof rec.phase === 'string' ? rec.phase : '';
    if (!TOOL_PHASES.has(phase)) {
      continue;
    }
    const toolCallId = typeof rec.toolCallId === 'string' ? rec.toolCallId : '';
    if (!toolCallId) {
      continue;
    }
    const atMs = finiteNumber(rec.at);
    let entry = entries.get(toolCallId);
    if (entry === undefined) {
      entry = {
        toolCallId,
        name: typeof rec.name === 'string' ? rec.name : '',
        status:
          phase === 'streaming'
            ? 'running'
            : (phase as WorkflowAgentToolCall['status']),
        input: undefined,
        hasInput: false,
        output: undefined,
        hasOutput: false,
        error: null,
        sideEffect: null,
        at: isoFromMs(rec.at),
        startMs: null,
        endMs: null,
        terminal: TERMINAL_TOOL_PHASES.has(phase),
      };
      entries.set(toolCallId, entry);
    } else {
      if (entry.terminal) {
        continue;
      }
      if (typeof rec.name === 'string' && rec.name.length > 0) {
        entry.name = rec.name;
      }
      if (phase === 'streaming') {
        entry.status = 'running';
      } else if (phase === 'requested') {
        entry.status = 'requested';
      } else if (phase === 'completed') {
        entry.status = 'completed';
        entry.terminal = true;
      } else if (phase === 'failed') {
        entry.status = 'failed';
        entry.terminal = true;
      } else if (phase === 'skipped') {
        entry.status = 'skipped';
        entry.terminal = true;
      }
    }
    if (rec.input !== undefined) {
      entry.input = rec.input;
      entry.hasInput = true;
    }
    if (rec.output !== undefined) {
      entry.output = rec.output;
      entry.hasOutput = true;
    }
    if (typeof rec.sideEffect === 'string' && rec.sideEffect.length > 0) {
      entry.sideEffect = rec.sideEffect;
    }
    if (phase === 'failed') {
      entry.error = typeof rec.message === 'string' ? rec.message : null;
    }
    if ((phase === 'streaming' || phase === 'requested') && atMs !== undefined) {
      if (entry.startMs === null) {
        entry.startMs = atMs;
      }
    }
    if (TERMINAL_TOOL_PHASES.has(phase) && atMs !== undefined) {
      entry.endMs = atMs;
    }
  }
  const calls: WorkflowAgentToolCall[] = [];
  for (const entry of entries.values()) {
    const durationMs =
      entry.startMs !== null && entry.endMs !== null && entry.endMs >= entry.startMs
        ? entry.endMs - entry.startMs
        : null;
    calls.push({
      toolCallId: entry.toolCallId,
      name: entry.name,
      status: entry.status,
      ...(entry.hasInput ? { input: entry.input } : {}),
      ...(entry.hasOutput ? { output: entry.output } : {}),
      error: entry.error,
      sideEffect: entry.sideEffect,
      durationMs,
      at: entry.at,
    });
  }
  return calls;
}

export function transcriptFromEvents(events: readonly SessionEvent[]): AgentExecutionTranscript {
  return {
    userPrompt: userPromptOf(events),
    finalText: finalTextOf(events),
    llmCalls: llmCallsOf(events),
    toolCalls: toolCallsOf(events),
  };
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
      events = await eventStore.listByRun(childRunId);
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
    const color =
      agent !== undefined ? nonEmptyString(agent.config.color) : null;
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
  ): GetWorkflowAgentStepExecutionResponse['usage'] {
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
