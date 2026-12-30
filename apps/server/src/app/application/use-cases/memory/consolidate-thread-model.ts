import {
  type CallModelResult,
  callModel,
  MEMORY_EXTRACTION_RUBRIC,
  MEMORY_RECONCILE_RUBRIC,
  type MemoryRecordSource,
  type ModelBinding,
  type ModelGatePorts,
  type PendingSessionEvent,
  type RunEventStore,
  type SemanticScope,
  type SessionEvent,
} from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type {
  AppliedMemoryFact,
  MemoryFactWrite,
  MemoryFactWriteInput,
} from '../../../domain/agent/agent-memory.port.ts';
import type { ModelCallRecorder } from '../../../domain/usage/model-call-ledger.port.ts';
import { compactEvents } from './consolidate-thread-model.helpers.ts';
import { type ConsolidationDecision, type MemoryCandidate } from './consolidation-decisions.ts';

export interface AgentModelCoords {
  provider: string;
  model: string;
  modelId?: string;
}

export type AgentModelCoordsResolver = (
  agent: AgentRecord,
) => Promise<AgentModelCoords | undefined>;

export type ConsolidateModelCoordsResolver = (
  modelId: string,
) => Promise<AgentModelCoords | undefined>;

export interface FactContextRow {
  id: string;
  text: string;
  key: string | null;
}

export interface AppliedCounts {
  added: number;
  updated: number;
  superseded: number;
  skipped: number;
  supersededPairs: Array<{ factId: string; supersededById: string }>;
  wrote: AppliedMemoryFact[];
}

export interface FactDecisionPlan {
  writes: MemoryFactWrite[];
  added: number;
  updated: number;
  skipped: number;
}

interface FactDecisionInput {
  context: FactContextRow[];
  candidates: MemoryCandidate[];
  decisions: ConsolidationDecision[];
  threadId?: string;
  source: MemoryRecordSource;
  scopeOf: (candidate: MemoryCandidate) => SemanticScope;
}

type PlannedDecision =
  | { kind: 'skipped' }
  | { kind: 'added' | 'updated' | 'superseded'; write: MemoryFactWrite };

export function planFactDecisions(input: FactDecisionInput): FactDecisionPlan {
  const plan: FactDecisionPlan = { writes: [], added: 0, updated: 0, skipped: 0 };
  for (const decision of input.decisions) {
    const planned = planDecision(input, decision);
    if (planned === undefined) {
      continue;
    }
    if (planned.kind === 'skipped') {
      plan.skipped += 1;
      continue;
    }
    plan.writes.push(planned.write);
    if (planned.kind === 'added') {
      plan.added += 1;
    }
    if (planned.kind === 'updated') {
      plan.updated += 1;
    }
  }
  return plan;
}

function planDecision(
  input: FactDecisionInput,
  decision: ConsolidationDecision,
): PlannedDecision | undefined {
  const candidate = input.candidates[decision.index];
  if (candidate === undefined) {
    return undefined;
  }
  if (decision.action === 'noop') {
    return { kind: 'skipped' };
  }
  const write = writeBaseOf(input, decision, candidate);
  const existing = existingFactOf(input, decision);
  if (decision.action === 'update') {
    return existing === null
      ? { kind: 'skipped' }
      : { kind: 'updated', write: { ...write, action: 'update', factId: existing.id } };
  }
  if (decision.action === 'supersede') {
    return existing === null
      ? { kind: 'skipped' }
      : { kind: 'superseded', write: { ...write, action: 'supersede', supersedes: existing.id } };
  }
  return { kind: 'added', write: { ...write, action: 'add' } };
}

function writeBaseOf(
  input: FactDecisionInput,
  decision: ConsolidationDecision,
  candidate: MemoryCandidate,
): MemoryFactWriteInput {
  return {
    text: decision.text ?? candidate.text,
    scope: input.scopeOf(candidate),
    ...(candidate.key === undefined ? {} : { key: candidate.key }),
    threadId: input.threadId,
    source: input.source,
    importance: decision.importance ?? candidate.importance,
  };
}

function existingFactOf(
  input: FactDecisionInput,
  decision: ConsolidationDecision,
): FactContextRow | null {
  if (decision.action !== 'update' && decision.action !== 'supersede') {
    return null;
  }
  return presentedFactOf(input.context, decision.existingId);
}

export function appliedCountsOf(plan: FactDecisionPlan, wrote: AppliedMemoryFact[]): AppliedCounts {
  const supersededPairs = plan.writes.flatMap((write, index) => {
    const result = wrote[index];
    if (write.action !== 'supersede' || write.supersedes === undefined || result === undefined) {
      return [];
    }
    return [{ factId: write.supersedes, supersededById: result.factId }];
  });
  return {
    added: plan.added,
    updated: plan.updated,
    superseded: supersededPairs.length,
    skipped: plan.skipped,
    supersededPairs,
    wrote,
  };
}

export interface ConsolidationEventInput {
  threadId: string;
  runId: string;
  agentId: string;
  counts: AppliedCounts;
  subtype?: 'memory.consolidated' | 'memory.reflected';
}

export function appendConsolidationEvents(
  events: RunEventStore,
  input: ConsolidationEventInput,
): void {
  const { threadId, runId, counts } = input;
  if (counts.added === 0 && counts.updated === 0 && counts.superseded === 0) {
    return;
  }
  const pending: PendingSessionEvent[] = [
    {
      type: 'memory',
      subtype: input.subtype ?? 'memory.consolidated',
      added: counts.added,
      updated: counts.updated,
      superseded: counts.superseded,
      skipped: counts.skipped,
      ...(counts.wrote.length > 0 ? { facts: counts.wrote } : {}),
    },
    ...counts.supersededPairs.map(
      (pair): PendingSessionEvent => ({
        type: 'memory',
        subtype: 'memory.superseded',
        factId: pair.factId,
        supersededById: pair.supersededById,
      }),
    ),
  ];
  try {
    const appended = events.appendForThread(threadId, runId, pending);
    void Promise.resolve(appended).catch(() => {});
  } catch {
    return;
  }
}

export async function resolveCoords(
  agent: AgentRecord,
  consolidateModelId: string | undefined,
  agentModelCoords: AgentModelCoordsResolver | undefined,
  consolidateModelCoords: ConsolidateModelCoordsResolver | undefined,
): Promise<{ coords: AgentModelCoords; overrideFailed: boolean } | null> {
  const override = consolidateModelId?.trim() ?? '';
  if (override !== '' && consolidateModelCoords !== undefined) {
    const overrideCoords = await consolidateModelCoords(override);
    if (overrideCoords !== undefined) {
      return { coords: overrideCoords, overrideFailed: false };
    }
    const fallback = await agentModelCoords?.(agent);
    return fallback === undefined ? null : { coords: fallback, overrideFailed: true };
  }
  const base = await agentModelCoords?.(agent);
  return base === undefined ? null : { coords: base, overrideFailed: false };
}

export async function completeOnce(
  binding: ModelBinding,
  prompt: string,
  gate?: ModelGatePorts,
): Promise<CallModelResult | undefined> {
  const stream = callModel({
    binding,
    prompt: '',
    messages: [{ role: 'user', content: prompt }],
    toolNames: [],
    signalOrRegistry: undefined,
    ...(gate ? { gate } : {}),
  });
  let completed: CallModelResult | undefined;
  for await (const chunk of stream) {
    if (chunk.type === 'completed') {
      completed = chunk;
    }
  }
  return completed;
}

export interface MemoryModelCallInput {
  record?: ModelCallRecorder;
  purpose: 'memory.consolidate' | 'memory.reflect';
  agentId: string;
  threadId?: string | null;
  runId?: string | null;
  binding: ModelBinding;
  coords: AgentModelCoords;
  prompt: string;
  gate?: ModelGatePorts;
}

export async function completeAndRecord(
  input: MemoryModelCallInput,
): Promise<CallModelResult | undefined> {
  const startedAt = Date.now();
  const entry = {
    kind: 'chat' as const,
    purpose: input.purpose,
    model: input.binding.model.name || input.coords.model,
    modelId: input.binding.model.id ?? input.coords.modelId ?? null,
    agentId: input.agentId,
    threadId: input.threadId ?? null,
    runId: input.runId ?? null,
  };
  try {
    const result = await completeOnce(input.binding, input.prompt, input.gate);
    if (input.record !== undefined) {
      await input.record({
        ...entry,
        status: result === undefined ? 'error' : 'ok',
        ...(result === undefined ? {} : { usage: result.usage }),
        durationMs: Date.now() - startedAt,
      });
    }
    return result;
  } catch (error) {
    if (input.record !== undefined) {
      await input.record({
        ...entry,
        status: 'error',
        durationMs: Date.now() - startedAt,
      });
    }
    throw error;
  }
}

export function extractionPrompt(
  pending: SessionEvent[],
  likedRunIds: ReadonlySet<string> = new Set(),
): string {
  return `${MEMORY_EXTRACTION_RUBRIC}\n\nConversation events (JSON):\n${JSON.stringify(
    compactEvents(pending, likedRunIds),
  )}`;
}

export function reconcilePrompt(candidates: MemoryCandidate[], context: FactContextRow[]): string {
  return `${MEMORY_RECONCILE_RUBRIC}\n\nCandidates (JSON):\n${JSON.stringify(
    candidates,
  )}\n\nExisting facts (JSON):\n${JSON.stringify(context)}`;
}

function presentedFactOf(
  context: FactContextRow[],
  existingId: string | undefined,
): FactContextRow | null {
  if (existingId === undefined) {
    return null;
  }
  return context.find((row) => row.id === existingId) ?? null;
}
