import type { EvalJsonValue, EvalScorecard } from '@harnesys/contracts';
import type {
  ScorecardAggregateData,
  ScorecardCaseOutcome,
  ScorecardDeterminismData,
  ScorecardFailureReason,
  ScorecardJsonRecord,
  ScorecardOriginData,
  ScorecardOutcomeCounts,
} from './scorecard-view-types';

export function asRecord(value: EvalJsonValue | undefined | null): ScorecardJsonRecord | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value;
}

export function asArray(value: EvalJsonValue | undefined | null): EvalJsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function text(record: ScorecardJsonRecord | null, keys: string[]): string | null {
  if (!record) {
    return null;
  }
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value;
    }
  }
  return null;
}

function count(record: ScorecardJsonRecord | null, keys: string[]): number | null {
  if (!record) {
    return null;
  }
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

function flag(record: ScorecardJsonRecord | null, keys: string[]): boolean | null {
  if (!record) {
    return null;
  }
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') {
      return value;
    }
  }
  return null;
}

export function stringList(record: ScorecardJsonRecord | null, keys: string[]): string[] {
  if (!record) {
    return [];
  }
  for (const key of keys) {
    const items = asArray(record[key]).filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0,
    );
    if (items.length > 0) {
      return items;
    }
  }
  return [];
}

function outcomesOf(record: ScorecardJsonRecord | null): ScorecardOutcomeCounts | null {
  const nested = asRecord(record?.outcomes);
  if (!nested) {
    return null;
  }
  return {
    passed: count(nested, ['passed']) ?? 0,
    failed: count(nested, ['failed']) ?? 0,
    runFailed: count(nested, ['runFailed', 'run_failed']) ?? 0,
    pending: count(nested, ['pending']) ?? 0,
  };
}

export function findAggregateRecord(
  root: ScorecardJsonRecord | null,
  scorecard: EvalScorecard,
): ScorecardJsonRecord | null {
  if (!root) {
    return null;
  }
  const direct = asRecord(root.aggregate);
  if (direct) {
    return direct;
  }
  const aggregateValue = root.aggregates;
  if (Array.isArray(aggregateValue)) {
    const records = aggregateValue
      .map((item) => asRecord(item))
      .filter((item): item is ScorecardJsonRecord => item !== null);
    if (records.length === 0) {
      return null;
    }
    const byVariant = records.find(
      (item) => text(item, ['variantId', 'variant_id']) === scorecard.variantId,
    );
    if (byVariant) {
      return byVariant;
    }
    const byLabel = records.find((item) => text(item, ['label']) === scorecard.label);
    return byLabel ?? records[0] ?? null;
  }
  const singleAggregate = asRecord(aggregateValue);
  if (singleAggregate) {
    return singleAggregate;
  }
  const summary = asRecord(root.summary);
  if (summary && (summary.metrics || summary.outcomes || summary.successRate !== undefined)) {
    return summary;
  }
  if (root.outcomes || root.metrics || root.successRate !== undefined || root.trialCount) {
    return root;
  }
  return null;
}

export function parseAggregate(
  aggregate: ScorecardJsonRecord | null,
  root: ScorecardJsonRecord | null,
): ScorecardAggregateData {
  const source = aggregate ?? root;
  const scoreRecord = asRecord(source?.score) ?? asRecord(root?.score);
  const metrics = asRecord(source?.metrics) ?? asRecord(root?.metrics);
  const costRecord = asRecord(metrics?.cost) ?? asRecord(source?.cost) ?? asRecord(root?.cost);
  const stability = asRecord(source?.stability) ?? asRecord(root?.stability);
  const artifactStability =
    asRecord(source?.artifactStability) ??
    asRecord(source?.artifact_stability) ??
    asRecord(root?.artifactStability);
  const scoreMean = count(scoreRecord, ['mean']);
  const scoreMedian = count(scoreRecord, ['median']);
  const scoreStddev = count(scoreRecord, ['stddev']);
  const score =
    scoreMean !== null && scoreMedian !== null && scoreStddev !== null
      ? { mean: scoreMean, median: scoreMedian, stddev: scoreStddev }
      : null;
  const costUsd = costRecord ? count(costRecord, ['usd']) : null;
  const costBasis = text(costRecord, ['basis']);
  const cost =
    costRecord && costBasis
      ? {
          usd: costUsd,
          known: count(costRecord, ['known']) ?? 0,
          total: count(costRecord, ['total']) ?? 0,
          basis: costBasis,
        }
      : null;
  const flaky =
    count(source, ['flakyCaseCount', 'flaky_case_count']) ??
    count(root, ['flakyCaseCount', 'flaky_case_count']) ??
    asArray(source?.flakyCases ?? root?.flakyCases).length;
  const successRate =
    count(source, ['successRate', 'success_rate']) ?? count(root, ['successRate', 'success_rate']);
  return {
    trialCount: count(source, ['trialCount', 'trial_count']) ?? count(root, ['trialCount']),
    outcomeCounts: outcomesOf(source) ?? outcomesOf(root),
    successRate,
    score,
    cost,
    stabilityFraction: count(stability, ['fraction']),
    consistentCases: count(stability, ['consistentCases', 'consistent_cases']),
    casesWithRepeats: count(stability, ['casesWithRepeats', 'cases_with_repeats']),
    manifestStability: count(artifactStability, ['manifestFraction', 'manifest_fraction']),
    finalTextStability: count(artifactStability, ['finalTextFraction', 'final_text_fraction']),
    flakyCaseCount: flaky,
  };
}

export function parseCases(
  root: ScorecardJsonRecord | null,
  aggregate: ScorecardJsonRecord | null,
): ScorecardCaseOutcome[] {
  if (!root) {
    return [];
  }
  const stability = asRecord(aggregate?.stability) ?? asRecord(root.stability);
  const candidateKeys = ['cases', 'caseOutcomes', 'case_outcomes', 'caseResults'];
  let rawCases: EvalJsonValue[] = [];
  for (const key of candidateKeys) {
    const value = root[key];
    if (Array.isArray(value) && value.length > 0) {
      rawCases = value;
      break;
    }
  }
  if (rawCases.length === 0) {
    rawCases = asArray(stability?.cases);
  }
  const cases: ScorecardCaseOutcome[] = [];
  for (const entry of rawCases) {
    const record = asRecord(entry);
    const caseId = text(record, ['caseId', 'case_id', 'id', 'key']);
    if (!record || !caseId) {
      continue;
    }
    const outcomes = outcomesOf(record);
    const stableValue = flag(record, ['stable']);
    const flakyValue = flag(record, ['flaky']);
    cases.push({
      caseId,
      title: text(record, ['title', 'name']),
      passed: outcomes?.passed ?? count(record, ['passed']) ?? 0,
      failed: outcomes?.failed ?? count(record, ['failed']) ?? 0,
      runFailed: outcomes?.runFailed ?? count(record, ['runFailed', 'run_failed']) ?? 0,
      pending: outcomes?.pending ?? count(record, ['pending']) ?? 0,
      passRate: count(record, ['passRate', 'pass_rate']),
      stable: stableValue ?? (flakyValue === null ? null : !flakyValue),
    });
  }
  return cases;
}

export function parseFailureReasons(root: ScorecardJsonRecord | null): ScorecardFailureReason[] {
  if (!root) {
    return [];
  }
  const diagnosis = asRecord(root.diagnosis);
  const candidates: Array<EvalJsonValue | undefined> = [
    root.failureReasons,
    root.failure_reasons,
    root.failures,
    root.failureTaxonomy,
    root.taxonomy,
    diagnosis?.taxonomy,
  ];
  let raw: EvalJsonValue[] = [];
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) {
      raw = candidate;
      break;
    }
  }
  const reasons: ScorecardFailureReason[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      reasons.push({ code: entry, count: 1 });
      continue;
    }
    const record = asRecord(entry);
    const code = text(record, ['code', 'taxonomy', 'reason', 'kind']);
    if (!record || !code) {
      continue;
    }
    reasons.push({ code, count: count(record, ['count', 'occurrences']) ?? 1 });
  }
  return reasons;
}

export function parseDeterminism(
  root: ScorecardJsonRecord | null,
): ScorecardDeterminismData | null {
  const value = root?.determinism;
  if (typeof value === 'string') {
    return { seed: null, temperature: null, applied: null, note: value };
  }
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  return {
    seed: count(record, ['seed']),
    temperature: count(record, ['temperature']),
    applied: flag(record, ['applied']),
    note: text(record, ['note']),
  };
}

export function parseOrigin(root: ScorecardJsonRecord | null): ScorecardOriginData | null {
  if (!root) {
    return null;
  }
  const record = asRecord(root.origin) ?? asRecord(asRecord(root.bench)?.origin);
  if (record) {
    return {
      kind: text(record, ['kind']) ?? 'user',
      agentId: text(record, ['agentId', 'agent_id']),
      threadId: text(record, ['threadId', 'thread_id']),
      runId: text(record, ['runId', 'run_id']),
    };
  }
  const kind = text(root, ['originKind', 'origin_kind']);
  if (!kind) {
    return null;
  }
  return {
    kind,
    agentId: text(root, ['originAgentId', 'origin_agent_id']),
    threadId: text(root, ['originThreadId', 'origin_thread_id']),
    runId: text(root, ['originRunId', 'origin_run_id']),
  };
}

export function parseReportRef(root: ScorecardJsonRecord | null): string | null {
  if (!root) {
    return null;
  }
  const direct = text(root, ['reportRef', 'reportExport', 'reportReference']);
  if (direct) {
    return direct;
  }
  const sourceReport = asRecord(root.sourceReport);
  const sourceExportedAt = text(sourceReport, ['exportedAt', 'exported_at']);
  const sourceDeepLink = text(sourceReport, ['deepLink', 'deep_link']);
  if (sourceExportedAt || sourceDeepLink) {
    return [sourceExportedAt ? `Exported ${sourceExportedAt}` : null, sourceDeepLink]
      .filter(Boolean)
      .join(' · ');
  }
  const report = root.report;
  if (typeof report === 'string') {
    return report;
  }
  const reportRecord = asRecord(report);
  const exportedAt = text(reportRecord, ['exportedAt', 'exported_at']);
  if (exportedAt) {
    return `Exported ${exportedAt}`;
  }
  const schemaVersion = count(reportRecord, ['schemaVersion']);
  if (schemaVersion !== null) {
    return `Report schemaVersion ${schemaVersion}`;
  }
  return null;
}
