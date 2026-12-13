import {
  GuardActionSchema,
  type GuardFinding,
  GuardFindingActionSchema,
  type GuardFindingHit,
  GuardFindingHitSchema,
  type GuardFindingsCounts,
  type GuardRelease,
  GuardSeamSchema,
  type GuardSkipReason,
  GuardSkipReasonSchema,
  type GuardVerdictLabel,
  GuardVerdictLabelSchema,
} from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { GuardFindingInput } from '../../domain/content-guard/guard-findings.port.ts';
import type { GuardFindingsTable, GuardReleasesTable } from '../persistence/schema/org-db.guard.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function writeRelease(
  executor: OrgExecutor,
  orgId: string,
  row: GuardFindingsTable,
  releasedBy: string | undefined,
): Promise<void> {
  const now = new Date().toISOString();
  await executor
    .insertInto('guard_releases')
    .values({
      org_id: orgId,
      content_hash: row.content_hash,
      finding_id: row.id,
      released_at: now,
      released_by: releasedBy ?? null,
      seam: row.seam,
      label: row.label,
      score: row.score,
      tool: row.tool,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'content_hash']).doUpdateSet({
        finding_id: row.id,
        released_at: now,
        released_by: releasedBy ?? null,
        seam: row.seam,
        label: row.label,
        score: row.score,
        tool: row.tool,
      }),
    )
    .execute();
  await executor
    .updateTable('guard_findings')
    .set({ released_at: now })
    .where('org_id', '=', orgId)
    .where('content_hash', '=', row.content_hash)
    .execute();
}

export async function revokeReleaseWith(
  executor: OrgExecutor,
  orgId: string,
  contentHash: string,
): Promise<boolean> {
  const deleted = await executor
    .deleteFrom('guard_releases')
    .where('org_id', '=', orgId)
    .where('content_hash', '=', contentHash)
    .executeTakeFirst();
  await executor
    .updateTable('guard_findings')
    .set({ released_at: null })
    .where('org_id', '=', orgId)
    .where('content_hash', '=', contentHash)
    .execute();
  return Number(deleted.numDeletedRows ?? 0) > 0;
}

export function findingRow(input: GuardFindingInput) {
  const now = new Date().toISOString();
  return {
    id: input.id,
    org_id: input.orgId,
    ts: now,
    seam: input.seam,
    action: input.action,
    planned_action: nullable(input.plannedAction),
    dry_run: input.dryRun ? 1 : 0,
    released_at: input.released ? now : null,
    agent_id: nullable(input.agentId),
    thread_id: nullable(input.threadId),
    run_id: nullable(input.runId),
    tool: nullable(input.tool),
    origin: nullable(input.origin),
    label: nullable(input.label),
    score: nullable(input.score),
    skipped: nullable(input.skipped),
    signals_json: JSON.stringify(input.signals),
    hits_json: JSON.stringify(input.hits),
    line: nullable(input.line),
    excerpt: nullable(input.excerpt),
    content_hash: input.contentHash,
    usage_id: nullable(input.usageId),
    model: nullable(input.model),
    model_id: nullable(input.modelId),
    rubric_hash: nullable(input.rubricHash),
  };
}

export async function pruneFindings(
  executor: OrgExecutor,
  orgId: string,
  retentionDays: number,
): Promise<void> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  await executor
    .deleteFrom('guard_findings')
    .where('org_id', '=', orgId)
    .where('ts', '<', cutoff)
    .execute();
}

export async function pruneReleases(
  executor: OrgExecutor,
  orgId: string,
  releaseDays: number,
): Promise<void> {
  const cutoff = new Date(Date.now() - releaseDays * 24 * 60 * 60 * 1000).toISOString();
  await executor
    .deleteFrom('guard_releases')
    .where('org_id', '=', orgId)
    .where('released_at', '<', cutoff)
    .execute();
}

export function toFinding(row: GuardFindingsTable): GuardFinding | undefined {
  const seam = GuardSeamSchema.safeParse(row.seam);
  const action = GuardFindingActionSchema.safeParse(row.action);
  if (!seam.success || !action.success) {
    return undefined;
  }
  const planned =
    row.planned_action === null ? undefined : GuardActionSchema.safeParse(row.planned_action);
  return {
    id: row.id,
    ts: row.ts,
    seam: seam.data,
    action: action.data,
    plannedAction: planned?.success === true ? planned.data : null,
    dryRun: row.dry_run === 1,
    released: row.released_at !== null,
    agentId: row.agent_id,
    threadId: row.thread_id,
    runId: row.run_id,
    tool: row.tool,
    origin: row.origin,
    label: labelOf(row.label),
    score: row.score,
    skipped: skipOf(row.skipped),
    signals: parseSignals(row.signals_json),
    hits: parseHits(row.hits_json),
    line: row.line,
    excerpt: row.excerpt,
    model: row.model,
    modelId: row.model_id,
    rubricHash: row.rubric_hash,
  };
}

export function toRelease(row: GuardReleasesTable): GuardRelease {
  const seam = row.seam === null ? undefined : GuardSeamSchema.safeParse(row.seam);
  return {
    contentHash: row.content_hash,
    releasedAt: row.released_at,
    releasedBy: row.released_by,
    findingId: row.finding_id,
    seam: seam?.success === true ? seam.data : null,
    label: labelOf(row.label),
    score: row.score,
    tool: row.tool,
  };
}

export function labelOf(value: string | null): GuardVerdictLabel | null {
  if (value === null) {
    return null;
  }
  const parsed = GuardVerdictLabelSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function skipOf(value: string | null): GuardSkipReason | null {
  if (value === null) {
    return null;
  }
  const parsed = GuardSkipReasonSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function nullable<T>(value: T | undefined): T | null {
  return value ?? null;
}

export function parseHits(raw: string): GuardFindingHit[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item) => {
      const hit = GuardFindingHitSchema.safeParse(item);
      return hit.success ? [hit.data] : [];
    });
  } catch {
    return [];
  }
}

export function parseSignals(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function emptyCounts(): GuardFindingsCounts {
  return { total: 0, flagged: 0, quarantined: 0, released: 0, skipped: 0, last24h: 0, last7d: 0 };
}
