import { DEFAULT_MEMORY_POLICY, parseMemoryPolicy } from '@harnesys/contracts';
import {
  type EpisodicHit,
  type EpisodicPort,
  type Logger,
  MEMORY_REFLECT_RUBRIC,
  type ModelGatePorts,
  type ModelsPort,
  type RunEventStore,
} from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { AgentMemoryReflectionPort } from '../../../domain/agent/agent-memory.port.ts';
import type { ModelCallRecorder } from '../../../domain/usage/model-call-ledger.port.ts';
import {
  type AgentModelCoordsResolver,
  type AppliedCounts,
  appendConsolidationEvents,
  appliedCountsOf,
  type ConsolidateModelCoordsResolver,
  completeAndRecord,
  planFactDecisions,
  resolveCoords,
} from './consolidate-thread-model.ts';
import {
  applyConfidenceThreshold,
  type MemoryCandidate,
  parseConsolidationVerdict,
} from './consolidation-decisions.ts';

const HOUR_MS = 3_600_000;

export interface ReflectThreadDeps {
  memory: AgentMemoryReflectionPort;
  models: ModelsPort;
  events: RunEventStore;
  logger: Logger;
  episodic?: EpisodicPort;
  agentModelCoords?: AgentModelCoordsResolver;
  consolidateModelCoords?: ConsolidateModelCoordsResolver;
  gate?: ModelGatePorts;
  record?: ModelCallRecorder;
}

export interface ReflectOrigin {
  threadId: string;
  runId: string;
}

export interface ReflectFactRow {
  id: string;
  text: string;
  key: string | null;
  importance: number;
}

export function reflectPrompt(
  sessionFacts: ReflectFactRow[],
  episodic: EpisodicHit[],
  longContext: ReflectFactRow[],
): string {
  const episodicSection =
    episodic.length === 0
      ? ''
      : `\n\nRecent episodic experience (JSON):\n${JSON.stringify(episodic.map(toEpisodicRow))}`;
  return `${MEMORY_REFLECT_RUBRIC}\n\nSession facts (JSON):\n${JSON.stringify(
    sessionFacts,
  )}${episodicSection}\n\nLong-term facts (JSON):\n${JSON.stringify(longContext)}`;
}

function toEpisodicRow(hit: EpisodicHit): { threadId: string; text: string } {
  const text =
    hit.text.length > EPISODIC_CLIP_CHARS ? `${hit.text.slice(0, EPISODIC_CLIP_CHARS)}…` : hit.text;
  return { threadId: hit.threadId, text };
}

const EPISODIC_CLIP_CHARS = 400;

export function reflectDue(
  lastReflectedAt: string | undefined,
  nowMs: number,
  intervalHours: number,
): boolean {
  if (lastReflectedAt === undefined || lastReflectedAt === '') {
    return true;
  }
  const lastMs = Date.parse(lastReflectedAt);
  if (!Number.isFinite(lastMs)) {
    return true;
  }
  return nowMs - lastMs >= intervalHours * HOUR_MS;
}

export class ReflectThreadUseCase {
  constructor(private readonly deps: ReflectThreadDeps) {}

  async execute(
    orgId: string,
    agent: AgentRecord,
    nowMs: number,
    origin?: ReflectOrigin,
  ): Promise<void> {
    try {
      await this.run(orgId, agent, nowMs, origin);
    } catch (err) {
      this.deps.logger.warn('memory reflect failed', {
        orgId,
        agentName: agent.name,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: guarded reflection pipeline with early exits
  private async run(
    orgId: string,
    agent: AgentRecord,
    nowMs: number,
    origin?: ReflectOrigin,
  ): Promise<void> {
    const policy = parseMemoryPolicy(agent.config.memoryPolicyJson);
    if (policy?.reflect !== true) {
      return;
    }
    const snapshot = await this.deps.memory.snapshotReflection(
      orgId,
      agent.name,
      policy.reflectFactsLimit ?? DEFAULT_MEMORY_POLICY.reflectFactsLimit,
    );
    if (!reflectDue(snapshot.lastReflectedAt, nowMs, policy.reflectInterval ?? 24)) {
      return;
    }
    const sessionRows = snapshot.sessionFacts;
    if (sessionRows.length === 0) {
      return;
    }
    const longRows = snapshot.longFacts;
    const episodic = await this.episodicHitsOf(
      orgId,
      agent.id,
      policy.reflectEpisodicLimit ?? DEFAULT_MEMORY_POLICY.reflectEpisodicLimit,
    );
    const resolved = await resolveCoords(
      agent,
      policy.consolidateModelId,
      this.deps.agentModelCoords,
      this.deps.consolidateModelCoords,
    );
    if (resolved === null) {
      this.deps.logger.warn('memory reflect skipped: no model', {
        orgId,
        agentName: agent.name,
      });
      return;
    }
    const binding = await this.deps.models.get(resolved.coords.provider, resolved.coords.model);
    const prompt = reflectPrompt(sessionRows, episodic, longRows);
    const result = await completeAndRecord({
      ...(this.deps.record === undefined ? {} : { record: this.deps.record }),
      purpose: 'memory.reflect',
      agentId: agent.id,
      threadId: origin?.threadId ?? null,
      runId: origin?.runId ?? null,
      binding,
      coords: resolved.coords,
      prompt,
      ...(this.deps.gate === undefined ? {} : { gate: this.deps.gate }),
    });
    if (result === undefined || result.finishReason !== 'stop') {
      this.deps.logger.warn('memory reflect llm failed', {
        orgId,
        agentName: agent.name,
        finishReason: result?.finishReason,
      });
      return;
    }
    const candidates = sessionRows.map(sessionCandidateOf);
    const decisions = applyConfidenceThreshold(
      parseConsolidationVerdict(result.text ?? '', candidates),
      policy.consolidateMinConfidence ?? DEFAULT_MEMORY_POLICY.consolidateMinConfidence,
    );
    const plan = planFactDecisions({
      context: longRows,
      candidates,
      decisions,
      source: 'compaction',
      scopeOf: () => 'long',
    });
    await this.deps.memory.applyReflection({
      orgId,
      agentName: agent.name,
      facts: plan.writes,
      reflectedAt: new Date(nowMs).toISOString(),
      ...(snapshot.lastReflectedAt === undefined
        ? {}
        : { expectedLastReflectedAt: snapshot.lastReflectedAt }),
      dedupe: {
        mode: policy.writeDedupeMode ?? DEFAULT_MEMORY_POLICY.writeDedupeMode,
        threshold: policy.writeDedupeThreshold ?? DEFAULT_MEMORY_POLICY.writeDedupeThreshold,
      },
      ...(origin === undefined
        ? {}
        : {
            afterCommit: (wrote) => {
              const counts = appliedCountsOf(plan, wrote);
              queueMicrotask(() => this.appendEvent(origin, agent, counts));
            },
          }),
    });
  }

  private appendEvent(origin: ReflectOrigin, agent: AgentRecord, counts: AppliedCounts): void {
    appendConsolidationEvents(this.deps.events, {
      threadId: origin.threadId,
      runId: origin.runId,
      agentId: agent.id,
      counts,
      subtype: 'memory.reflected',
    });
  }

  private async episodicHitsOf(
    orgId: string,
    agentId: string,
    limit: number,
  ): Promise<EpisodicHit[]> {
    if (this.deps.episodic === undefined) {
      return [];
    }
    return this.deps.episodic.search({ orgId, query: '', agentId, limit });
  }
}

function sessionCandidateOf(row: ReflectFactRow): MemoryCandidate {
  return {
    text: row.text,
    scope: 'session',
    ...(row.key === null ? {} : { key: row.key }),
    importance: row.importance,
  };
}
