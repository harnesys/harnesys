import { DEFAULT_PROMOTE_CONFIDENCE, parseMemoryPolicy } from '@harnesys/contracts';
import { and, asc, desc, eq, gte, isNull } from 'drizzle-orm';
import type { Logger, ModelQuotaPort, ModelsPort } from 'harnesys';
import { evaluateDecision, MEMORY_PROMOTE_CANDIDATES_LIMIT } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { OrgMemoryPromotionStore } from '../../../infra/memory/org-memory-promotion.store.ts';
import { OrgMemoryTraceStore } from '../../../infra/memory/org-memory-trace.store.ts';
import type { OrgSqliteDb } from '../../../infra/org-sqlite/org-sqlite-session.ts';
import { memoryFactsTable } from '../../../infra/org-sqlite/schema/agent-memory.ts';
import {
  type DecisionModelCoordsResolver,
  fallbackVerdictsOf,
  NO_DECISION_MODEL_REASON,
  type PromoteCandidate,
  type PromoteVerdict,
  promoteTraceRowsOf,
  promoteTriageBatches,
  promoteTriageQuestions,
  promoteTriageState,
  triageVerdictsOf,
} from './promote-triage.ts';

export interface PromoteFactsDeps {
  db: OrgSqliteDb;
  agents: AgentRegistryPort;
  logger: Logger;
  triageRubric: string;
  models?: ModelsPort;
  decisionCoords?: DecisionModelCoordsResolver;
  quota?: ModelQuotaPort;
}

interface TriageOutcome {
  verdicts: PromoteVerdict[];
  model: string | null;
  reason: string | null;
}

export class PromoteFactsUseCase {
  private readonly promotions: OrgMemoryPromotionStore;
  private readonly traces: OrgMemoryTraceStore;

  constructor(private readonly deps: PromoteFactsDeps) {
    this.promotions = new OrgMemoryPromotionStore(deps.db);
    this.traces = new OrgMemoryTraceStore(deps.db);
  }

  async execute(orgId: string, agent: AgentRecord): Promise<void> {
    const policy = parseMemoryPolicy(agent.config.memoryPolicyJson);
    if (policy?.promote !== true) {
      return;
    }
    const threshold = policy.promoteConfidence ?? DEFAULT_PROMOTE_CONFIDENCE;
    const facts = this.candidateFactsOf(orgId, agent.name, policy.promoteThreshold ?? 8);
    if (facts.length === 0) {
      return;
    }
    const outcome = await this.triageOf(orgId, agent, facts, threshold);
    const now = new Date().toISOString();
    const promoted = outcome.verdicts
      .filter((verdict) => verdict.verdict !== 'dropped')
      .map((verdict) => verdict.id);
    for (const factId of promoted) {
      this.promotions.insertPending({
        id: crypto.randomUUID(),
        orgId,
        agentName: agent.name,
        factId,
        createdAt: now,
      });
    }
    this.traces.recordAll(
      orgId,
      promoteTraceRowsOf(facts, outcome.verdicts, {
        agentName: agent.name,
        threshold,
        model: outcome.model,
        reason: outcome.reason,
        rubric: this.deps.triageRubric,
        createdAt: now,
      }),
    );
    this.deps.logger.info('memory promotions queued', {
      orgId,
      agentName: agent.name,
      count: promoted.length,
    });
  }

  private async triageOf(
    orgId: string,
    agent: AgentRecord,
    facts: PromoteCandidate[],
    threshold: number,
  ): Promise<TriageOutcome> {
    const coords = this.deps.decisionCoords?.();
    if (coords === undefined || this.deps.models === undefined) {
      return {
        verdicts: fallbackVerdictsOf(facts),
        model: null,
        reason: NO_DECISION_MODEL_REASON,
      };
    }
    const model = `${coords.provider} / ${coords.model}`;
    try {
      const binding = await this.deps.models.get(coords.provider, coords.model);
      const verdicts: PromoteVerdict[] = [];
      for (const batch of promoteTriageBatches(facts)) {
        const result = await evaluateDecision(
          binding,
          {
            state: promoteTriageState(batch),
            questions: promoteTriageQuestions(batch, this.deps.triageRubric),
          },
          { quota: this.deps.quota },
        );
        verdicts.push(...triageVerdictsOf(result, batch, threshold));
      }
      this.deps.logger.info('memory promotion triage', {
        orgId,
        agentName: agent.name,
        kept: verdicts.filter((verdict) => verdict.verdict === 'promoted').length,
        dropped: verdicts.filter((verdict) => verdict.verdict === 'dropped').length,
        decisionProvider: coords.provider,
        decisionModel: coords.model,
      });
      return { verdicts, model, reason: null };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.warnTriageFallback(orgId, agent.name, reason);
      return { verdicts: fallbackVerdictsOf(facts), model, reason };
    }
  }

  private warnTriageFallback(orgId: string, agentName: string, reason: string): void {
    this.deps.logger.warn('memory promotion triage fallback: promoting all candidates', {
      orgId,
      agentName,
      reason,
    });
  }

  private candidateFactsOf(
    orgId: string,
    agentName: string,
    threshold: number,
  ): PromoteCandidate[] {
    return this.deps.db
      .select({
        id: memoryFactsTable.id,
        text: memoryFactsTable.text,
        importance: memoryFactsTable.importance,
      })
      .from(memoryFactsTable)
      .where(
        and(
          eq(memoryFactsTable.orgId, orgId),
          eq(memoryFactsTable.agentName, agentName),
          eq(memoryFactsTable.scope, 'long'),
          isNull(memoryFactsTable.supersededBy),
          gte(memoryFactsTable.importance, threshold),
        ),
      )
      .orderBy(desc(memoryFactsTable.updatedAt), asc(memoryFactsTable.id))
      .limit(MEMORY_PROMOTE_CANDIDATES_LIMIT)
      .all()
      .map((row) => ({ id: row.id, text: row.text, importance: row.importance }));
  }
}
