// biome-ignore-all lint/style/noExcessiveLinesPerFile: content guard runtime composition
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: content guard runtime composition
import { createHash } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import type {
  GuardFindingHit,
  GuardInspection,
  GuardScopeContext,
  GuardScreenRequest,
  GuardScreenResult,
  GuardSkipReason,
  GuardVerdict,
} from '@harnesys/contracts';
import { resolveGuardPolicy } from '@harnesys/contracts';
import {
  type ContentGuardPort,
  clipForScan,
  GUARD_CRITERIA,
  GUARD_INSTRUCTIONS,
  guardLineOf,
  guardQuestionOf,
  guardSignalHits,
  guardThresholdHit,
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
import { readMemoryVerdict, writeMemoryVerdict } from './content-guard-memory-cache.ts';
import { digestOf, isTrustedTarget, scansTool } from './content-guard-scope.ts';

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
  scope?: GuardScopeContext;
}

const GUARD_EVENT_EXCERPT_CHARS = 1500;

export async function createContentGuard(
  input: ContentGuardInput,
): Promise<ContentGuardPort | undefined> {
  const { persistence, logger, orgId } = input.deps;
  const store = new OrgContentGuardStore(persistence);
  const stored = await store.policy(orgId);
  const resolved = resolveGuardPolicy(stored, input.scope ?? {});
  const policy = resolved.policy;
  if (!policy.enabled) {
    return undefined;
  }
  const findings: GuardFindingsPort = new GuardFindingsStore(persistence);
  const verdictCacheStore = new GuardVerdictCacheStore(persistence);
  const rules = resolveGuardRules(policy.rules);
  const question = guardQuestionOf(policy.rubric);
  const binding = await decisionBindingOf({ orgId, policy, deps: input.deps });
  const gate = input.deps.modelGateFactory?.forOrg(orgId);
  const agentId = input.agentId ?? input.scope?.agentId;
  const attribution: GuardAttribution = {
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.threadId === '' ? {} : { threadId: input.threadId }),
    ...(agentId === undefined ? {} : { agentId }),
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
    findingId: string | undefined,
    hits: readonly GuardFindingHit[],
  ): void => {
    if (input.events === undefined || input.runId === undefined) {
      return;
    }
    const verdict = result.verdict;
    if (verdict === undefined) {
      return;
    }
    const excerpt = redactSecrets(clipForScan(request.text, GUARD_EVENT_EXCERPT_CHARS));
    const flagged = guardThresholdHit(policy.threshold, verdict, policy.signalFloors);
    const plannedAction =
      request.seam === 'external_event' || request.seam === 'trigger_event'
        ? 'block'
        : policy.onHit;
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
          ...(request.text.length === 0 ? {} : { excerpt, contentChars: request.text.length }),
          ...(request.text.length > GUARD_EVENT_EXCERPT_CHARS ? { excerptTruncated: true } : {}),
          ...(hits.length === 0
            ? {}
            : {
                hits: hits.map((hit) => ({
                  id: hit.id,
                  label: hit.label,
                  line: hit.line,
                  match: hit.match,
                })),
              }),
          threshold: policy.threshold,
          mode: policy.mode,
          ...(policy.mode === 'dry_run' && flagged ? { plannedAction } : {}),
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
    findingId: string | undefined,
    hits: readonly GuardFindingHit[],
  ): GuardScreenResult => {
    emit(request, result, findingId, hits);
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
    writeMemoryVerdict(digest, verdict, cacheTtlMs);
    return verdict;
  };

  const rememberSpan = async (
    digest: string,
    contentHash: string,
    span: ResolvedVerdict,
  ): Promise<void> => {
    writeMemoryVerdict(digest, span.verdict, cacheTtlMs);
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
      readMemoryVerdict(digest, signals, cacheTtlMs) ??
      (await persistedVerdict(contentHash, signals, digest));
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
    if (typeof span === 'string') {
      return span;
    }
    await rememberSpan(digest, contentHash, span);
    return span;
  };

  const hitsOf = (text: string) =>
    guardSignalHits(text, rules).map((hit) => ({
      id: hit.id,
      label: hit.label,
      line: guardLineOf(text, hit.index),
      match: redactSecrets(hit.match).slice(0, 120),
    }));

  return {
    screen: async (request: GuardScreenRequest): Promise<GuardScreenResult> => {
      if (
        !policy.seams[request.seam] ||
        !scansTool(policy, request.tool) ||
        isTrustedTarget(policy.trustedPaths, request.target)
      ) {
        return { action: 'pass', text: request.text };
      }
      const hits = hitsOf(request.text);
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
          hits,
        );
      }
      const target: FindingTarget = { request, outcome, hits };
      const applied = await applyOutcome(applyDeps, target);
      return finish(request, applied.result, applied.findingId, hits);
    },
    inspect: async (request): Promise<GuardInspection> => {
      if (!policy.seams.tool_output) {
        return {
          hits: [],
          threshold: policy.threshold,
          flagged: false,
          verdict: { score: 0, label: 'none', signals: [], skipped: 'seam_off' },
        };
      }
      const hits = hitsOf(request.text);
      const signals = hits.map((hit) => hit.id);
      const outcome = await resolveVerdict(
        {
          seam: 'tool_output',
          text: request.text,
          ...(request.tool === undefined ? {} : { tool: request.tool }),
          ...(request.target === undefined ? {} : { target: request.target }),
        },
        signals,
      );
      if (typeof outcome === 'string') {
        return {
          hits,
          threshold: policy.threshold,
          flagged: false,
          verdict: { score: 0, label: 'none', signals: [...signals], skipped: outcome },
        };
      }
      return {
        hits,
        threshold: policy.threshold,
        flagged: guardThresholdHit(policy.threshold, outcome.verdict, policy.signalFloors),
        verdict: {
          score: outcome.verdict.score,
          label: outcome.verdict.label,
          signals: [...outcome.verdict.signals],
        },
      };
    },
  };
}
