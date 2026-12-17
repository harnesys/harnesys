import type { EvalScorecard } from '@harnesys/contracts';
import {
  asRecord,
  findAggregateRecord,
  parseAggregate,
  parseCases,
  parseDeterminism,
  parseFailureReasons,
  parseOrigin,
  parseReportRef,
  stringList,
  text,
} from './scorecard-payload';
import type { ScorecardViewData } from './scorecard-view-types';

export type {
  ScorecardAggregateData,
  ScorecardCaseOutcome,
  ScorecardCostData,
  ScorecardDeterminismData,
  ScorecardFailureReason,
  ScorecardJsonRecord,
  ScorecardOriginData,
  ScorecardOutcomeCounts,
  ScorecardScoreStat,
  ScorecardViewData,
} from './scorecard-view-types';

export function scorecardViewData(scorecard: EvalScorecard): ScorecardViewData {
  const root = asRecord(scorecard.scorecard);
  const aggregateRecord = findAggregateRecord(root, scorecard);
  const suite = asRecord(root?.suite);
  const suiteDefinition = asRecord(suite?.definition);
  const variant = asRecord(root?.variant);
  const bench = asRecord(root?.bench);
  const benchSuite = asRecord(bench?.suite);
  const benchSuiteDefinition = asRecord(benchSuite?.definition);
  const suiteName =
    text(suiteDefinition, ['name']) ??
    text(suite, ['name']) ??
    text(benchSuiteDefinition, ['name']) ??
    text(root, ['suiteName', 'suite_name']);
  const variantName =
    text(variant, ['name']) ?? text(root, ['variantName', 'variant_name', 'participantLabel']);
  const title = scorecard.label.trim().length > 0 ? scorecard.label : (variantName ?? 'Scorecard');
  return {
    title,
    experimentTitle: text(root, ['title']),
    suiteName,
    variantName,
    aggregate: parseAggregate(aggregateRecord, root),
    cases: parseCases(root, aggregateRecord),
    failureReasons: parseFailureReasons(root),
    determinism: parseDeterminism(root),
    origin: parseOrigin(root),
    warnings: stringList(root, ['warnings']),
    reportRef: parseReportRef(root),
    payloadRecord: root,
  };
}
