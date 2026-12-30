import { createHash } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import type {
  GuardAction,
  GuardFindingAction,
  GuardFindingHit,
  GuardPolicy,
  GuardScreenRequest,
  GuardScreenResult,
  GuardSeam,
  GuardSkipReason,
} from '@harnesys/contracts';
import {
  guardThresholdHit,
  quarantinedNotice,
  redactSecrets,
  untrustedHeader,
  withGuardHeader,
} from 'harnesys';
import type {
  GuardFindingInput,
  GuardFindingsPort,
} from '../../domain/content-guard/guard-findings.port.ts';
import type { ResolvedVerdict } from './content-guard-decision.ts';

export interface GuardAttribution {
  runId?: string;
  threadId?: string;
  agentId?: string;
}

export interface GuardState {
  batches: number;
  seen: number;
  skipped: Set<string>;
}

export interface FindingTarget {
  request: GuardScreenRequest;
  outcome: ResolvedVerdict;
  hits: GuardFindingHit[];
}

export interface AppliedOutcome {
  result: GuardScreenResult;
  findingId?: string;
}

export interface ApplyDeps {
  orgId: string;
  policy: GuardPolicy;
  findings: GuardFindingsPort;
  logger: Logger;
  attribution: GuardAttribution;
  releasesActiveSince: string;
  rubricHash: string;
}

interface FindingResolved {
  id: string;
  action: GuardFindingAction;
  plannedAction?: 'pass' | 'tag' | 'quarantine' | 'block';
  released?: boolean;
  skipped?: GuardSkipReason;
  excerpt?: string;
}

export async function applyOutcome(
  deps: ApplyDeps,
  target: FindingTarget,
): Promise<AppliedOutcome> {
  const { request, outcome } = target;
  const flagged = guardThresholdHit(
    deps.policy.threshold,
    outcome.verdict,
    deps.policy.signalFloors,
  );
  if (!flagged) {
    return { result: { action: 'pass', text: request.text, verdict: outcome.verdict } };
  }
  const released =
    request.seam === 'external_event' || request.seam === 'trigger_event'
      ? false
      : await deps.findings.isReleased(deps.orgId, hashOf(request.text), deps.releasesActiveSince);
  const planned = plannedActionOf(request.seam, deps.policy, released);
  const action = deps.policy.mode === 'enforce' ? planned : 'pass';
  const findingId = crypto.randomUUID();
  const excerptChars = deps.policy.excerptChars;
  await recordFinding(deps, target, {
    id: findingId,
    action,
    ...(deps.policy.mode === 'enforce' ? {} : { plannedAction: planned }),
    released,
    ...(excerptChars > 0 ? { excerpt: redactSecrets(request.text.slice(0, excerptChars)) } : {}),
  });
  return {
    result: {
      action,
      text: deliveredText(action, request, outcome, {
        ...(target.hits[0]?.line === undefined ? {} : { line: target.hits[0].line }),
        findingId,
        released,
      }),
      verdict: outcome.verdict,
    },
    findingId,
  };
}

export async function recordSkipped(
  deps: ApplyDeps,
  state: GuardState,
  target: FindingTarget,
  reason: GuardSkipReason,
): Promise<string | undefined> {
  const key = `${target.request.seam}:${reason}`;
  if (state.skipped.has(key)) {
    return undefined;
  }
  state.skipped.add(key);
  const id = crypto.randomUUID();
  await recordFinding(deps, target, { id, action: 'skipped', skipped: reason });
  return id;
}

async function recordFinding(
  deps: ApplyDeps,
  target: FindingTarget,
  resolved: FindingResolved,
): Promise<void> {
  const entry = findingInput(deps, target, resolved);
  try {
    await deps.findings.record(entry);
  } catch (error) {
    deps.logger.warn(
      { orgId: deps.orgId, seam: target.request.seam, error: messageOf(error) },
      'content guard finding write failed',
    );
  }
}

function findingInput(
  deps: ApplyDeps,
  target: FindingTarget,
  resolved: FindingResolved,
): GuardFindingInput {
  const { request, outcome, hits } = target;
  const line = hits[0]?.line;
  return {
    id: resolved.id,
    orgId: deps.orgId,
    seam: request.seam,
    action: resolved.action,
    ...(resolved.plannedAction === undefined ? {} : { plannedAction: resolved.plannedAction }),
    dryRun: deps.policy.mode !== 'enforce',
    released: resolved.released === true,
    ...deps.attribution,
    ...(request.tool === undefined ? {} : { tool: request.tool }),
    ...(request.origin === undefined ? {} : { origin: request.origin }),
    label: outcome.verdict.label,
    score: outcome.verdict.score,
    ...(resolved.skipped === undefined ? {} : { skipped: resolved.skipped }),
    signals: hits.map((hit) => hit.id),
    hits,
    ...(line === undefined ? {} : { line }),
    ...(resolved.excerpt === undefined ? {} : { excerpt: resolved.excerpt }),
    contentHash: hashOf(request.text),
    ...(outcome.usageId === undefined ? {} : { usageId: outcome.usageId }),
    ...(outcome.model === undefined ? {} : { model: outcome.model }),
    ...(outcome.modelId === undefined ? {} : { modelId: outcome.modelId }),
    rubricHash: deps.rubricHash,
    retentionDays: deps.policy.retentionDays,
    releaseDays: deps.policy.releaseDays,
  };
}

function deliveredText(
  action: GuardAction,
  request: GuardScreenRequest,
  outcome: ResolvedVerdict,
  finding: { line?: number; findingId: string; released: boolean },
): string {
  const where = {
    source: request.tool ?? request.seam,
    ...(request.origin === undefined ? {} : { origin: request.origin }),
  };
  if (action === 'quarantine') {
    return quarantinedNotice({
      ...where,
      verdict: outcome.verdict,
      ...(finding.line === undefined ? {} : { line: finding.line }),
      findingId: finding.findingId,
      bytes: Buffer.byteLength(request.text, 'utf8'),
      sha256: hashOf(request.text),
    });
  }
  if (action === 'tag') {
    return withGuardHeader(
      request.text,
      untrustedHeader({
        ...where,
        verdict: { ...outcome.verdict, ...(finding.released ? { released: true } : {}) },
      }),
    );
  }
  return request.text;
}

function plannedActionOf(
  seam: GuardSeam,
  policy: GuardPolicy,
  released: boolean,
): 'tag' | 'quarantine' | 'block' {
  if (seam === 'external_event' || seam === 'trigger_event') {
    return 'block';
  }
  if (released) {
    return 'tag';
  }
  return policy.onHit;
}

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
