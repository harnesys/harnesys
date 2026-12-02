import { parseMemoryPolicy } from '@harnesys/contracts';
import {
  type Logger,
  MEMORY_EXTRACTION_MAX_EVENTS,
  type ModelBinding,
  type ModelQuotaPort,
  type ModelsPort,
  type ModelUsage,
  type RunEventStore,
  type SessionEvent,
} from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type {
  AgentMemoryConsolidationPort,
  AppliedMemoryFact,
} from '../../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { packsFromConfig } from '../../../infra/runtime/agent-definition.mapper.ts';
import { parseExtractionFacts } from './consolidate-thread-model.helpers.ts';
import {
  type AgentModelCoords,
  type AgentModelCoordsResolver,
  type AppliedCounts,
  appendConsolidationEvents,
  appliedCountsOf,
  type ConsolidateModelCoordsResolver,
  completeOnce,
  extractionPrompt,
  type FactContextRow,
  type FactDecisionPlan,
  planFactDecisions,
  reconcilePrompt,
  resolveCoords,
  usageOf,
} from './consolidate-thread-model.ts';
import {
  type ConsolidationDecision,
  type MemoryCandidate,
  parseConsolidationVerdict,
  pendingEventsOf,
} from './consolidation-decisions.ts';
import { PromoteFactsUseCase } from './promote-facts.use-case.ts';
import { ReflectThreadUseCase } from './reflect-thread.use-case.ts';

export interface ConsolidateThreadDeps {
  memory: AgentMemoryConsolidationPort;
  models: ModelsPort;
  events: RunEventStore;
  agents: AgentRegistryPort;
  logger: Logger;
  agentModelCoords?: AgentModelCoordsResolver;
  consolidateModelCoords?: ConsolidateModelCoordsResolver;
  quota?: ModelQuotaPort;
  reflect?: ReflectThreadUseCase;
  promote?: PromoteFactsUseCase;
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
  usage: ModelUsage;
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
    if (policy?.consolidate === false) {
      return;
    }
    const prepared = await this.pendingOf(orgId, agent, threadId);
    const pending = prepared.pending;
    if (pending.length === 0) {
      return;
    }
    const window = windowOf(pending);
    if (window.consumed.length < pending.length) {
      this.deps.logger.warn('consolidation backlog', {
        orgId,
        threadId,
        runId,
        consolidation_backlog: { total: pending.length, consumed: window.consumed.length },
      });
    }
    const resolved = await resolveCoords(
      agent,
      policy?.consolidateModelId,
      this.deps.agentModelCoords,
      this.deps.consolidateModelCoords,
    );
    if (resolved === null) {
      this.deps.logger.warn('memory consolidation skipped: no model', { orgId, threadId, runId });
      return;
    }
    if (resolved.overrideFailed) {
      this.deps.logger.warn('consolidation model override unresolvable, using agent model', {
        orgId,
        threadId,
        runId,
        consolidateModelId: policy?.consolidateModelId,
      });
    }
    const coords = resolved.coords;
    const binding = await this.deps.models.get(coords.provider, coords.model);
    const extraction = await completeOnce(
      binding,
      extractionPrompt(window.consumed),
      this.deps.quota,
    );
    if (extraction === undefined || extraction.finishReason !== 'stop') {
      this.deps.logger.warn('memory extraction failed', {
        orgId,
        threadId,
        runId,
        finishReason: extraction?.finishReason,
      });
      return;
    }
    const candidates = parseExtractionFacts(extraction.text ?? '');
    const usage = usageOf(coords, extraction);
    const decisions = await this.decideOf({
      binding,
      coords,
      orgId,
      agentName: agent.name,
      threadId,
      runId,
      candidates,
      context: prepared.context,
      usage,
    });
    if (decisions === undefined) {
      return;
    }
    const last = window.consumed[window.consumed.length - 1];
    const counts = await this.apply({
      orgId,
      agent,
      threadId,
      runId,
      context: prepared.context,
      candidates,
      decisions,
      cursor: { lastRunId: last?.runId ?? '', lastSeq: last?.seq ?? 0 },
      usage,
    });
    await this.chainMemoryPasses({ orgId, agent, threadId, runId, counts });
  }

  private async chainMemoryPasses(input: {
    orgId: string;
    agent: AgentRecord;
    threadId: string;
    runId: string;
    counts: AppliedCounts;
  }): Promise<void> {
    if (input.counts.added + input.counts.updated === 0) {
      return;
    }
    try {
      await this.deps.reflect?.execute(input.orgId, input.agent, Date.now(), {
        threadId: input.threadId,
        runId: input.runId,
      });
    } catch (err) {
      this.warnPassFailed(input.orgId, 'reflect', err);
    }
    try {
      await this.deps.promote?.execute(input.orgId, input.agent);
    } catch (err) {
      this.warnPassFailed(input.orgId, 'promote', err);
    }
  }

  private warnPassFailed(orgId: string, pass: string, err: unknown): void {
    this.deps.logger.warn(`memory ${pass} failed`, {
      orgId,
      err: err instanceof Error ? err.message : String(err),
    });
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
  ): Promise<{ pending: SessionEvent[]; context: FactContextRow[] }> {
    const snapshot = await this.deps.memory.snapshot(orgId, agent.name, threadId);
    const threadEvents = await this.deps.events.listByThread(threadId);
    return {
      pending: pendingEventsOf(threadEvents, snapshot.cursor),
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
    agentName: string;
    threadId: string;
    runId: string;
    candidates: MemoryCandidate[];
    context: FactContextRow[];
    usage: ModelUsage;
  }): Promise<ConsolidationDecision[] | undefined> {
    if (input.candidates.length === 0) {
      return [];
    }
    const reconcile = await completeOnce(
      input.binding,
      reconcilePrompt(input.candidates, input.context),
      this.deps.quota,
    );
    if (reconcile === undefined || reconcile.finishReason !== 'stop') {
      this.deps.logger.warn('memory reconcile failed', {
        orgId: input.orgId,
        threadId: input.threadId,
        runId: input.runId,
        finishReason: reconcile?.finishReason,
      });
      return undefined;
    }
    const reconcileUsage = usageOf(input.coords, reconcile);
    input.usage.promptTokens += reconcileUsage.promptTokens;
    input.usage.generatedTokens += reconcileUsage.generatedTokens;
    return parseConsolidationVerdict(reconcile.text ?? '', input.candidates);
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
        usage: input.usage,
      });
    });
  }
}

function windowOf(pending: SessionEvent[]): { consumed: SessionEvent[] } {
  return {
    consumed:
      pending.length <= MEMORY_EXTRACTION_MAX_EVENTS
        ? pending
        : pending.slice(0, MEMORY_EXTRACTION_MAX_EVENTS),
  };
}
