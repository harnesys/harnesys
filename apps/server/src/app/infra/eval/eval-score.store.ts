import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import {
  type EvalPinnedSuite,
  EvalPinnedSuiteSchema,
  type EvalScore,
  type EvalScoreDraft,
  EvalScoreSchema,
} from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { publishEvalBenchChange } from '../../domain/eval/eval-bench-change.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalGradeValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  type EvalScoreListFilter,
  EvalScoreRepositoryPort,
} from '../../domain/eval/eval-score-repository.port.ts';
import {
  assertCriterionKeyAllowedForSuite,
  assertEvalScoreDraftValid,
} from '../../domain/eval/eval-scoring.ts';
import { assertPinnedSuiteValid } from '../../domain/eval/eval-suite.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { EvalScoresTable } from '../persistence/schema/org-db.eval-lab.ts';
import { loadGradeSubjectContext } from './eval-grade.store.context.ts';

type ScoreRow = Selectable<EvalScoresTable>;

function passedColumn(value: boolean | null): number | null {
  if (value === null) {
    return null;
  }
  return value ? 1 : 0;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new EvalGradeValidation('score_json_invalid');
  }
}

function scoreFromRow(row: ScoreRow): EvalScore {
  const parsed = EvalScoreSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    benchId: row.bench_id,
    trialId: row.trial_id,
    runId: row.run_id,
    participantId: row.participant_id,
    caseId: row.case_id,
    repeatIndex: row.repeat_index,
    criterionKey: row.criterion_key,
    graderKind: row.grader_kind,
    graderId: row.grader_id,
    graderVersion: row.grader_version,
    passed: row.passed === null ? null : row.passed !== 0,
    score: row.score,
    confidence: row.confidence,
    rationale: row.rationale,
    evidence: parseJson(row.evidence_json),
    provenance: parseJson(row.provenance_json),
    createdAt: row.created_at,
  });
  if (!parsed.success) {
    throw new EvalGradeValidation('score_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function parseStoredSuite(raw: string | null): EvalPinnedSuite | null {
  if (raw === null || raw.trim().length === 0) {
    return null;
  }
  const parsed = EvalPinnedSuiteSchema.safeParse(parseJson(raw));
  if (!parsed.success) {
    throw new EvalGradeValidation('score_suite_snapshot_invalid', {
      issues: parsed.error.issues,
    });
  }
  assertPinnedSuiteValid(parsed.data);
  return parsed.data;
}

@Injectable()
export class EvalScoreStore extends EvalScoreRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly hub?: EvalEventHubPort,
  ) {
    super();
  }

  override async appendScores(
    orgId: string,
    benchId: string,
    trialId: string,
    runId: string,
    scores: readonly EvalScoreDraft[],
  ): Promise<EvalScore[]> {
    const drafts = scores.map((draft) => assertEvalScoreDraftValid(draft));
    const results = await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const subject = await loadGradeSubjectContext({
          orgId,
          benchId,
          trialId,
          runId,
          executor,
          session,
        });
        const suite = parseStoredSuite(subject.suiteRaw);
        for (const draft of drafts) {
          assertCriterionKeyAllowedForSuite(suite, draft.criterionKey, subject.trial.caseId);
        }
        const createdAt = new Date().toISOString();
        const results: EvalScore[] = [];
        for (const draft of drafts) {
          const row: ScoreRow = {
            org_id: orgId,
            id: randomUUID(),
            bench_id: benchId,
            trial_id: trialId,
            run_id: runId,
            participant_id: subject.trial.participantId,
            case_id: subject.trial.caseId,
            repeat_index: subject.trial.repeatIndex,
            criterion_key: draft.criterionKey,
            grader_kind: draft.graderKind,
            grader_id: draft.graderId,
            grader_version: draft.graderVersion,
            passed: passedColumn(draft.passed),
            score: draft.score,
            confidence: draft.confidence,
            rationale: draft.rationale,
            evidence_json: JSON.stringify(draft.evidence),
            provenance_json: JSON.stringify(draft.provenance),
            created_at: createdAt,
          };
          await executor.insertInto('eval_scores').values(row).execute();
          results.push(scoreFromRow(row));
        }
        return results;
      },
      'eval score append',
    );
    const first = results[0];
    if (first !== undefined) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'score.updated', {
        participantId: first.participantId,
        runId,
        trialId,
      });
    }
    return results;
  }

  override async listScores(
    orgId: string,
    benchId: string,
    filter?: EvalScoreListFilter,
  ): Promise<EvalScore[]> {
    const session = await this.provider.openOrg(orgId);
    let query = readExecutorFor(orgId, session)
      .selectFrom('eval_scores')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('bench_id', '=', benchId);
    if (filter?.trialId !== undefined) {
      query = query.where('trial_id', '=', filter.trialId);
    }
    if (filter?.runId !== undefined) {
      query = query.where('run_id', '=', filter.runId);
    }
    const rows = await query.orderBy('created_at', 'asc').orderBy('id', 'asc').execute();
    return rows.map((row) => scoreFromRow(row));
  }

  override async listTrialIds(orgId: string, benchId: string): Promise<string[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await readExecutorFor(orgId, session)
      .selectFrom('eval_scores')
      .select('trial_id')
      .distinct()
      .where('org_id', '=', orgId)
      .where('bench_id', '=', benchId)
      .orderBy('trial_id', 'asc')
      .execute();
    return rows.map((row) => row.trial_id);
  }
}
