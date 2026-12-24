import { DEFAULT_PROMOTE_CONFIDENCE, parseMemoryPolicy } from '@harnesys/contracts';
import type { Logger, ModelGatePorts, ModelsPort } from 'harnesys';
import { evaluateDecision } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentPromotionStorePort } from '../../../domain/agent/agent-memory.port.ts';
import { measuredCall } from '../../../domain/usage/measured-call.ts';
import type { ModelCallRecorder } from '../../../domain/usage/model-call-ledger.port.ts';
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
  promotions: AgentPromotionStorePort;
  logger: Logger;
  triageRubric: string;
  record: ModelCallRecorder;
  models?: ModelsPort;
  decisionCoords?: DecisionModelCoordsResolver;
  gate?: ModelGatePorts;
}

interface TriageOutcome {
  verdicts: PromoteVerdict[];
  model: string | null;
  reason: string | null;
}

export class PromoteFactsUseCase {
  constructor(private readonly deps: PromoteFactsDeps) {}

  async execute(orgId: string, agent: AgentRecord): Promise<void> {
    const policy = parseMemoryPolicy(agent.config.memoryPolicyJson);
    if (policy?.promote !== true) {
      return;
    }
    const threshold = policy.promoteConfidence ?? DEFAULT_PROMOTE_CONFIDENCE;
    const facts = await this.deps.promotions.candidates(
      orgId,
      agent.name,
      policy.promoteThreshold ?? 8,
      policy.promoteCandidatesLimit,
    );
    if (facts.length === 0) {
      return;
    }
    const outcome = await this.triageOf(orgId, agent, facts, threshold);
    const now = new Date().toISOString();
    const allowFallback = policy.promoteOnMissingModel === true;
    const promoted = outcome.verdicts
      .filter(
        (verdict) =>
          verdict.verdict === 'promoted' || (allowFallback && verdict.verdict === 'fallback'),
      )
      .map((verdict) => verdict.id);
    await this.deps.promotions.applyPromotions({
      orgId,
      pending: promoted.map((factId) => ({
        id: crypto.randomUUID(),
        orgId,
        agentName: agent.name,
        factId,
        createdAt: now,
      })),
      traces: promoteTraceRowsOf(facts, outcome.verdicts, {
        agentName: agent.name,
        threshold,
        model: outcome.model,
        reason: outcome.reason,
        rubric: this.deps.triageRubric,
        createdAt: now,
      }),
    });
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
    const coords = await this.deps.decisionCoords?.();
    if (coords === undefined || this.deps.models === undefined) {
      this.deps.logger.warn('memory promotion triage skipped: no decision model', {
        orgId,
        agentName: agent.name,
        reason: NO_DECISION_MODEL_REASON,
      });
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
        const result = await measuredCall(
          this.deps.record,
          {
            kind: 'decision',
            purpose: 'memory.triage',
            model: binding.name,
            modelId: binding.model.id ?? null,
            agentId: agent.id,
          },
          () =>
            evaluateDecision(
              binding,
              {
                state: promoteTriageState(batch),
                questions: promoteTriageQuestions(batch, this.deps.triageRubric),
              },
              this.deps.gate === undefined ? {} : { gate: this.deps.gate },
            ),
          (decisionResult) => decisionResult.usage,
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
    this.deps.logger.warn('memory promotion triage failed: recording fallback verdicts', {
      orgId,
      agentName,
      reason,
    });
  }
}
