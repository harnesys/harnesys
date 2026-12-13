import { createHash } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import type {
  GuardScreenRequest,
  GuardScreenResult,
  GuardSkipReason,
  GuardVerdict,
} from '@harnesys/contracts';
import {
  type ContentGuardPort,
  clipForScan,
  guardLineOf,
  guardSignalHits,
  type RunEventStore,
  shouldScan,
} from 'harnesys';
import type { GuardFindingsPort } from '../../domain/content-guard/guard-findings.port.ts';
import type { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import type { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import type { ModelCallRecorder } from '../../domain/usage/model-call-ledger.port.ts';
import { GuardFindingsStore } from '../content-guard/guard-findings.store.ts';
import { OrgContentGuardStore } from '../content-guard/org-content-guard.store.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { recordModelCall } from '../usage/record-model-call.ts';
import {
  type ApplyDeps,
  applyOutcome,
  type FindingTarget,
  type GuardAttribution,
  type GuardState,
  recordSkipped,
} from './content-guard-apply.ts';
import { decisionBindingOf, evaluateSpan, type ResolvedVerdict } from './content-guard-decision.ts';

const VERDICT_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedVerdict {
  expiresAt: number;
  verdict: GuardVerdict;
}

const verdictCache = new Map<string, CachedVerdict>();

export interface ContentGuardDeps {
  orgId: string;
  persistence: PersistenceProvider;
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets?: SecretStorePort;
  logger: Logger;
  modelGateFactory?: ModelGateFactoryPort;
}

export interface ContentGuardInput {
  deps: ContentGuardDeps;
  events?: RunEventStore;
  threadId: string;
  runId?: string;
  agentId?: string;
}

export async function createContentGuard(
  input: ContentGuardInput,
): Promise<ContentGuardPort | undefined> {
  const { persistence, logger, orgId } = input.deps;
  const store = new OrgContentGuardStore(persistence);
  const policy = await store.policy(orgId);
  if (!policy.enabled) {
    return undefined;
  }
  const findings: GuardFindingsPort = new GuardFindingsStore(persistence);
  const binding = await decisionBindingOf({ orgId, policy, deps: input.deps });
  const gate = input.deps.modelGateFactory?.forOrg(orgId);
  const attribution: GuardAttribution = {
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.threadId === '' ? {} : { threadId: input.threadId }),
    ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
  };
  const spend = await store.spendToday(orgId);
  const remainingUsd = Math.max(0, policy.usdPerDay - spend.usd);
  const state: GuardState = {
    batches: Math.min(policy.batchesPerRun, Math.max(0, policy.batchesPerDay - spend.calls)),
    seen: 0,
    skipped: new Set<string>(),
  };
  const applyDeps: ApplyDeps = { orgId, policy, findings, logger, attribution };
  const record: ModelCallRecorder = (entry) =>
    recordModelCall({ provider: persistence, logger }, orgId, entry);

  const emit = (
    request: GuardScreenRequest,
    result: GuardScreenResult,
    findingId?: string,
  ): void => {
    if (input.events === undefined || input.runId === undefined) {
      return;
    }
    const verdict = result.verdict;
    if (verdict === undefined) {
      return;
    }
    try {
      const appended = input.events.appendForThread(input.threadId, input.runId, [
        {
          type: 'guard',
          seam: request.seam,
          action: result.action,
          ...(findingId === undefined ? {} : { findingId }),
          ...(request.tool === undefined ? {} : { tool: request.tool }),
          ...(request.origin === undefined ? {} : { origin: request.origin }),
          score: verdict.score,
          label: verdict.label,
          signals: [...verdict.signals],
          ...(verdict.skipped === undefined ? {} : { skipped: verdict.skipped }),
        },
      ]);
      void Promise.resolve(appended).catch(() => undefined);
    } catch {
      // a guard event must never break the run
    }
  };

  const finish = (
    request: GuardScreenRequest,
    result: GuardScreenResult,
    findingId?: string,
  ): GuardScreenResult => {
    emit(request, result, findingId);
    return result;
  };

  const resolveVerdict = async (
    request: GuardScreenRequest,
    signals: string[],
  ): Promise<ResolvedVerdict | GuardSkipReason> => {
    if (binding === undefined) {
      return 'no_model';
    }
    if (remainingUsd <= 0 || state.batches <= 0) {
      return 'budget';
    }
    const clipped = clipForScan(request.text, policy.charsPerScan);
    const digest = `${orgId}:${digestOf(clipped)}`;
    const cached = verdictCache.get(digest);
    if (cached !== undefined && cached.expiresAt > Date.now()) {
      return { verdict: { ...cached.verdict, signals } };
    }
    state.batches -= 1;
    const span = await evaluateSpan({
      binding,
      text: clipped,
      signals,
      seam: request.seam,
      record,
      logger,
      orgId,
      ...(gate === undefined ? {} : { gate }),
      attribution,
    });
    if (span === undefined) {
      return 'invalid';
    }
    verdictCache.set(digest, { expiresAt: Date.now() + VERDICT_TTL_MS, verdict: span.verdict });
    return span;
  };

  return {
    screen: async (request: GuardScreenRequest): Promise<GuardScreenResult> => {
      if (
        !policy.seams[request.seam] ||
        (request.tool !== undefined && policy.skipTools.includes(request.tool))
      ) {
        return { action: 'pass', text: request.text };
      }
      const hits = guardSignalHits(request.text);
      const signals = hits.map((hit) => hit.id);
      const line = hits[0] === undefined ? undefined : guardLineOf(request.text, hits[0].index);
      state.seen += 1;
      if (
        !shouldScan({
          text: request.text,
          signals: hits,
          heuristics: policy.heuristics,
          sampleEveryN: policy.sampleEveryN,
          seen: state.seen,
        })
      ) {
        return { action: 'pass', text: request.text };
      }
      const outcome = await resolveVerdict(request, signals);
      if (typeof outcome === 'string') {
        const skippedVerdict: GuardVerdict = {
          score: 0,
          label: 'none',
          signals,
          skipped: outcome,
        };
        const target: FindingTarget = {
          request,
          outcome: { verdict: skippedVerdict },
          signals,
          ...(line === undefined ? {} : { line }),
        };
        const findingId = await recordSkipped(applyDeps, state, target, outcome);
        return finish(
          request,
          { action: 'pass', text: request.text, verdict: skippedVerdict },
          findingId,
        );
      }
      const target: FindingTarget = {
        request,
        outcome,
        signals,
        ...(line === undefined ? {} : { line }),
      };
      const applied = await applyOutcome(applyDeps, target);
      return finish(request, applied.result, applied.findingId);
    },
  };
}

function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
