import { createHash } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import type {
  GuardPolicy,
  GuardScreenRequest,
  GuardScreenResult,
  GuardSkipReason,
  GuardVerdict,
} from '@harnesys/contracts';
import {
  type ContentGuardPort,
  clipForScan,
  GUARD_CRITERIA,
  GUARD_INSTRUCTIONS,
  guardLineOf,
  guardQuestionOf,
  guardSignalHits,
  type RunEventStore,
  redactSecrets,
  resolveGuardRules,
  shouldScan,
} from 'harnesys';
import type { GuardFindingsPort } from '../../domain/content-guard/guard-findings.port.ts';
import type { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import type { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import type { ModelCallRecorder } from '../../domain/usage/model-call-ledger.port.ts';
import { GuardFindingsStore } from '../content-guard/guard-findings.store.ts';
import { GuardVerdictCacheStore } from '../content-guard/guard-verdict-cache.store.ts';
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
  const verdictCacheStore = new GuardVerdictCacheStore(persistence);
  const rules = resolveGuardRules(policy.rules);
  const question = guardQuestionOf(policy.rubric);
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
  const applyDeps: ApplyDeps = {
    orgId,
    policy,
    findings,
    logger,
    attribution,
    releasesActiveSince: new Date(
      Date.now() - policy.releaseDays * 24 * 60 * 60 * 1000,
    ).toISOString(),
    rubricHash: createHash('sha256')
      .update(
        JSON.stringify({
          instructions: policy.rubric.instructions ?? GUARD_INSTRUCTIONS,
          criteria: { ...GUARD_CRITERIA, ...(policy.rubric.criteria ?? {}) },
          rules: policy.rules,
        }),
      )
      .digest('hex'),
  };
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

  const cacheTtlMs = policy.verdictCacheHours * 60 * 60 * 1000;
  const profileHash = createHash('sha256')
    .update(
      JSON.stringify({
        instructions: policy.rubric.instructions ?? GUARD_INSTRUCTIONS,
        criteria: { ...GUARD_CRITERIA, ...(policy.rubric.criteria ?? {}) },
        model: binding?.model.id ?? binding?.model.name ?? null,
      }),
    )
    .digest('hex');
  const cachedVerdict = (digest: string, signals: string[]): GuardVerdict | undefined => {
    if (cacheTtlMs <= 0) {
      return undefined;
    }
    const cached = verdictCache.get(digest);
    if (cached === undefined || cached.expiresAt <= Date.now()) {
      return undefined;
    }
    return { ...cached.verdict, signals };
  };
  const rememberVerdict = (digest: string, verdict: GuardVerdict): void => {
    if (cacheTtlMs > 0) {
      verdictCache.set(digest, { expiresAt: Date.now() + cacheTtlMs, verdict });
    }
  };
  const persistedVerdict = async (
    contentHash: string,
    signals: string[],
    digest: string,
  ): Promise<GuardVerdict | undefined> => {
    if (cacheTtlMs <= 0) {
      return undefined;
    }
    const stored = await verdictCacheStore.get({
      orgId,
      contentHash,
      profileHash,
      now: new Date().toISOString(),
    });
    if (stored === undefined) {
      return undefined;
    }
    const verdict: GuardVerdict = { score: stored.score, label: stored.label, signals };
    rememberVerdict(digest, verdict);
    return verdict;
  };

  const rememberSpan = async (
    digest: string,
    contentHash: string,
    span: ResolvedVerdict,
  ): Promise<void> => {
    rememberVerdict(digest, span.verdict);
    if (cacheTtlMs <= 0) {
      return;
    }
    try {
      await verdictCacheStore.put({
        orgId,
        contentHash,
        profileHash,
        label: span.verdict.label,
        score: span.verdict.score,
        ...(span.model === undefined ? {} : { model: span.model }),
        expiresAt: new Date(Date.now() + cacheTtlMs).toISOString(),
      });
    } catch (error) {
      logger.warn(
        { orgId, error: error instanceof Error ? error.message : String(error) },
        'content guard verdict cache write failed',
      );
    }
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
    const contentHash = digestOf(clipped);
    const digest = `${orgId}:${contentHash}`;
    const cached =
      cachedVerdict(digest, signals) ?? (await persistedVerdict(contentHash, signals, digest));
    if (cached !== undefined) {
      return { verdict: cached };
    }
    state.batches -= 1;
    const span = await evaluateSpan({
      binding,
      question,
      text: clipped,
      signals,
      seam: request.seam,
      record,
      logger,
      orgId,
      ...(gate === undefined ? {} : { gate }),
      timeoutMs: policy.decisionTimeoutMs,
      attribution,
    });
    if (span === undefined) {
      return 'invalid';
    }
    await rememberSpan(digest, contentHash, span);
    return span;
  };

  return {
    screen: async (request: GuardScreenRequest): Promise<GuardScreenResult> => {
      if (
        !policy.seams[request.seam] ||
        !scansTool(policy, request.tool) ||
        isTrustedTarget(policy.trustedPaths, request.target)
      ) {
        return { action: 'pass', text: request.text };
      }
      const hits = guardSignalHits(request.text, rules).map((hit) => ({
        id: hit.id,
        label: hit.label,
        line: guardLineOf(request.text, hit.index),
        match: redactSecrets(hit.match).slice(0, 120),
      }));
      const signals = hits.map((hit) => hit.id);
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
          hits,
        };
        const findingId = await recordSkipped(applyDeps, state, target, outcome);
        return finish(
          request,
          { action: 'pass', text: request.text, verdict: skippedVerdict },
          findingId,
        );
      }
      const target: FindingTarget = { request, outcome, hits };
      const applied = await applyOutcome(applyDeps, target);
      return finish(request, applied.result, applied.findingId);
    },
  };
}

function isTrustedTarget(trustedPaths: readonly string[], target: string | undefined): boolean {
  if (target === undefined) {
    return false;
  }
  return trustedPaths.some((prefix) => prefix.length > 0 && target.startsWith(prefix));
}

function scansTool(policy: GuardPolicy, tool: string | undefined): boolean {
  if (tool === undefined || policy.tools.mode === 'all') {
    return true;
  }
  const listed = policy.tools.names.includes(tool);
  return policy.tools.mode === 'only' ? listed : !listed;
}

function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
