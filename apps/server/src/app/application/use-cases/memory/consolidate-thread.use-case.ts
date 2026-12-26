import { DEFAULT_MEMORY_POLICY, parseMemoryPolicy } from '@harnesys/contracts';
import {
  type Logger,
  type ModelBinding,
  type ModelGatePorts,
  type ModelsPort,
  type RunEventStore,
  type SessionEvent,
} from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type {
  AgentMemoryConsolidationPort,
  AppliedMemoryFact,
} from '../../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ModelCallRecorder } from '../../../domain/usage/model-call-ledger.port.ts';
import { packsFromConfig } from '../../../infra/runtime/agent-definition.mapper.ts';
import { parseExtractionFacts, windowOfEvents } from './consolidate-thread-model.helpers.ts';
import {
  type AgentModelCoords,
  type AgentModelCoordsResolver,
  type AppliedCounts,
  appendConsolidationEvents,
  appliedCountsOf,
  type ConsolidateModelCoordsResolver,
  completeAndRecord,
  completeOnce,
  extractionPrompt,
  type FactContextRow,
  type FactDecisionPlan,
  planFactDecisions,
  reconcilePrompt,
  resolveCoords,
} from './consolidate-thread-model.ts';
import { applyRunRatings, runRatingCountsOf } from './consolidate-thread-ratings.ts';
import {
  applyConfidenceThreshold,
  type ConsolidationDecision,
  filterCandidatesByConfidence,
  type MemoryCandidate,
  parseConsolidationVerdict,
  pendingEventsOf,
} from './consolidation-decisions.ts';

export interface ConsolidateThreadDeps {
  memory: AgentMemoryConsolidationPort;
  models: ModelsPort;
  events: RunEventStore;
  agents: AgentRegistryPort;
  logger: Logger;
  agentModelCoords?: AgentModelCoordsResolver;
  consolidateModelCoords?: ConsolidateModelCoordsResolver;
  gate?: ModelGatePorts;
  record?: ModelCallRecorder;
}

interface ApplyInput {
  orgId: string;
  agent: AgentRecord;
  threadId: string;
  runId: string;
  context: FactContextRow[];
  candidates: MemoryCandidate[];
  decisions: ConsolidationDecision[];
  cursor: { lastRunId: string; lastSeq: number };
  dedupeMode: 'off' | 'warn' | 'require-supersede';
  dedupeThreshold: number;
}

export class ConsolidateThreadUseCase {
  constructor(private readonly deps: ConsolidateThreadDeps) {}

  async execute(orgId: string, threadId: string, runId: string): Promise<void> {
    try {
      await this.run(orgId, threadId, runId);
    } catch (err) {
      this.deps.logger.warn('memory consolidation failed', {
        orgId,
        threadId,
        runId,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private async run(orgId: string, threadId: string, runId: string): Promise<void> {
    const agent = await this.agentOf(orgId, threadId);
    if (agent === undefined) {
      return;
    }
    const policy = parseMemoryPolicy(agent.config.memoryPolicyJson);
    if (policy?.consolidate !== true) {
      return;
    }
    const prepared = await this.pendingOf(
      orgId,
      agent,
      threadId,
      policy?.reconcileFactsLimit ?? DEFAULT_MEMORY_POLICY.reconcileFactsLimit,
    );
    const pending = prepared.pending;
    if (pending.length === 0) {
      return;
    }
    const consumed = windowOfEvents(
      pending,
      policy?.extractMaxEvents ?? DEFAULT_MEMORY_POLICY.extractMaxEvents,
      policy?.extractMaxInputChars ?? DEFAULT_MEMORY_POLICY.extractMaxInputChars,
      prepared.likedRunIds,
    );
    if (consumed.length < pending.length) {
      this.deps.logger.warn('consolidation backlog', {
        orgId,
        threadId,
        runId,
        consolidation_backlog: { total: pending.length, consumed: consumed.length },
      });
    }
    const extracted = await this.extractOf({
      orgId,
      threadId,
      runId,
      agent,
      policy,
      events: consumed,
      likedRunIds: prepared.likedRunIds,
    });
    if (extracted === undefined) {
      return;
    }
    const { binding, coords, extraction } = extracted;
    const minConfidence =
      policy?.consolidateMinConfidence ?? DEFAULT_MEMORY_POLICY.consolidateMinConfidence;
    const candidates = filterCandidatesByConfidence(
      parseExtractionFacts(extraction.text ?? ''),
      minConfidence,
    );
    const decisions = await this.decideOf({
      binding,
      coords,
      orgId,
      agentId: agent.id,
      threadId,
      runId,
      candidates,
      context: prepared.context,
      minConfidence,
    });
    if (decisions === undefined) {
      return;
    }
    const last = consumed[consumed.length - 1];
    await this.apply({
      orgId,
      agent,
      threadId,
      runId,
      context: prepared.context,
      candidates,
      decisions,
      cursor: { lastRunId: last?.runId ?? '', lastSeq: last?.seq ?? 0 },
      dedupeMode: policy?.writeDedupeMode ?? DEFAULT_MEMORY_POLICY.writeDedupeMode,
      dedupeThreshold: policy?.writeDedupeThreshold ?? DEFAULT_MEMORY_POLICY.writeDedupeThreshold,
    });
  }

  private async extractOf(input: {
    orgId: string;
    threadId: string;
    runId: string;
    agent: AgentRecord;
    policy: ReturnType<typeof parseMemoryPolicy>;
    events: SessionEvent[];
    likedRunIds: ReadonlySet<string>;
  }): Promise<
    | {
        binding: ModelBinding;
        coords: AgentModelCoords;
        extraction: NonNullable<Awaited<ReturnType<typeof completeOnce>>>;
      }
    | undefined
  > {
    const resolved = await resolveCoords(
      input.agent,
      input.policy?.consolidateModelId,
      this.deps.agentModelCoords,
      this.deps.consolidateModelCoords,
    );
    if (resolved === null) {
      this.deps.logger.warn('memory consolidation skipped: no model', {
        orgId: input.orgId,
        threadId: input.threadId,
        runId: input.runId,
      });
      return undefined;
    }
    if (resolved.overrideFailed) {
      this.deps.logger.warn('consolidation model override unresolvable, using agent model', {
        orgId: input.orgId,
        threadId: input.threadId,
        runId: input.runId,
        consolidateModelId: input.policy?.consolidateModelId,
      });
    }
    const coords = resolved.coords;
    const binding = await this.deps.models.get(coords.provider, coords.model);
    const extraction = await completeAndRecord({
      ...(this.deps.record === undefined ? {} : { record: this.deps.record }),
      purpose: 'memory.consolidate',
      agentId: input.agent.id,
      threadId: input.threadId,
      runId: input.runId,
      binding,
      coords,
      prompt: extractionPrompt(input.events, input.likedRunIds),
      ...(this.deps.gate === undefined ? {} : { gate: this.deps.gate }),
    });
    if (extraction === undefined || extraction.finishReason !== 'stop') {
      this.deps.logger.warn('memory extraction failed', {
        orgId: input.orgId,
        threadId: input.threadId,
        runId: input.runId,
        finishReason: extraction?.finishReason,
      });
      return undefined;
    }
    return { binding, coords, extraction };
  }

  private async agentOf(orgId: string, threadId: string): Promise<AgentRecord | undefined> {
    const agentId = await this.deps.memory.threadAgentId(orgId, threadId);
    if (agentId === undefined) {
      return undefined;
    }
    const agent = await this.deps.agents.findById(orgId, agentId);
    if (!agent || agent.level === 'delegate') {
      return undefined;
    }
    if (!packsFromConfig(agent.config)['semantic-memory']) {
      return undefined;
    }
    return agent;
  }

  private async pendingOf(
    orgId: string,
    agent: AgentRecord,
    threadId: string,
    factLimit: number,
  ): Promise<{
    pending: SessionEvent[];
    likedRunIds: Set<string>;
    context: FactContextRow[];
  }> {
    const snapshot = await this.deps.memory.snapshot(orgId, agent.name, threadId, factLimit);
    const threadEvents = await this.deps.events.listByThread(threadId);
    const pending = pendingEventsOf(threadEvents, snapshot.cursor);
    const ratings = runRatingCountsOf(
      await this.deps.memory.threadRunRatings(orgId, threadId, agent.id),
    );
    const rated = applyRunRatings(pending, ratings);
    return {
      pending: rated.pending,
      likedRunIds: rated.likedRunIds,
      context: snapshot.presentedFacts.map((row) => ({
        id: row.id,
        text: row.text,
        key: row.key,
      })),
    };
  }

  private async decideOf(input: {
    binding: ModelBinding;
    coords: AgentModelCoords;
    orgId: string;
    agentId: string;
    threadId: string;
    runId: string;
    candidates: MemoryCandidate[];
    context: FactContextRow[];
    minConfidence: number;
  }): Promise<ConsolidationDecision[] | undefined> {
    if (input.candidates.length === 0) {
      return [];
    }
    const reconcile = await completeAndRecord({
      ...(this.deps.record === undefined ? {} : { record: this.deps.record }),
      purpose: 'memory.consolidate',
      agentId: input.agentId,
      threadId: input.threadId,
      runId: input.runId,
      binding: input.binding,
      coords: input.coords,
      prompt: reconcilePrompt(input.candidates, input.context),
      ...(this.deps.gate === undefined ? {} : { gate: this.deps.gate }),
    });
    if (reconcile === undefined || reconcile.finishReason !== 'stop') {
      this.deps.logger.warn('memory reconcile failed', {
        orgId: input.orgId,
        threadId: input.threadId,
        runId: input.runId,
        finishReason: reconcile?.finishReason,
      });
      return undefined;
    }
    return applyConfidenceThreshold(
      parseConsolidationVerdict(reconcile.text ?? '', input.candidates),
      input.minConfidence,
    );
  }

  private async apply(input: ApplyInput): Promise<AppliedCounts> {
    const plan: FactDecisionPlan = planFactDecisions({
      context: input.context,
      candidates: input.candidates,
      decisions: input.decisions,
      threadId: input.threadId,
      source: 'agent',
      scopeOf: (candidate) => candidate.scope,
    });
    const wrote = await this.deps.memory.apply({
      orgId: input.orgId,
      agentName: input.agent.name,
      threadId: input.threadId,
      facts: plan.writes,
      cursor: { ...input.cursor, updatedAt: new Date().toISOString() },
      dedupe: { mode: input.dedupeMode, threshold: input.dedupeThreshold },
      afterCommit: (applied) => this.emitEvents(input, plan, applied),
    });
    return appliedCountsOf(plan, wrote);
  }

  private emitEvents(input: ApplyInput, plan: FactDecisionPlan, wrote: AppliedMemoryFact[]): void {
    const counts = appliedCountsOf(plan, wrote);
    queueMicrotask(() => {
      appendConsolidationEvents(this.deps.events, {
        threadId: input.threadId,
        runId: input.runId,
        agentId: input.agent.id,
        counts,
      });
    });
  }
}
