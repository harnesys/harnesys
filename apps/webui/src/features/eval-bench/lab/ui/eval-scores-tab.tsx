import type {
  EvalBenchSnapshot,
  EvalExperimentReport,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { type EvalTrialScoresView, evalBenchScoresQuery } from '@/shared/api/eval-lab';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { EvalVerdictPanel } from '../../ui/eval-verdict-panel';
import { NO_CRITERIA_HINT, reportHasCriteria } from '../model/eval-view-model';
import { useGradeEvalTrial } from '../model/use-eval-lab';
import { EvalScoreEditor } from './eval-score-editor';
import { EvalCriteriaEffective, EvalScoreRows } from './eval-score-rows';

const DEFAULT_PRECEDENCE = ['human', 'checker', 'judge'];

function summaryLabel(trial: EvalTrialScoresView, hasCriteria: boolean): string {
  if (trial.summary.passed === true) {
    return 'Passed';
  }
  if (trial.summary.passed === false) {
    return 'Failed';
  }
  if (!hasCriteria) {
    return 'Not auto-graded';
  }
  if (trial.summary.pending) {
    return 'Pending';
  }
  return 'Ungraded';
}

function summaryClass(trial: EvalTrialScoresView, hasCriteria: boolean): string {
  if (trial.summary.passed === true) {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  if (trial.summary.passed === false) {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  if (!hasCriteria) {
    return 'text-muted-foreground';
  }
  return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
}

function gradeButtonTitle(hasCriteria: boolean, runId: string | null): string {
  if (!hasCriteria) {
    return 'No grading criteria for this prompt test';
  }
  if (runId) {
    return 'Run checker/judge grading again for this trial';
  }
  return 'Trial has no run yet';
}

function hasJudgeUnavailable(trial: EvalTrialScoresView): boolean {
  return trial.scores.some((score) => score.rationale.includes('judge_unavailable'));
}

function pendingCriteria(trial: EvalTrialScoresView): string[] {
  return trial.summary.criteria
    .filter((criterion) => criterion.pending)
    .map((criterion) => criterion.criterionKey);
}

function pendingNoticeText(
  pending: string[],
  judgeUnavailable: boolean,
  summaryPending: boolean,
): string | null {
  if (pending.length > 0) {
    return `Pending grading for: ${pending.join(', ')}. A judge criterion may be unavailable until a model is configured.`;
  }
  if (judgeUnavailable) {
    return 'Judge was unavailable for at least one criterion; effective score falls back by precedence.';
  }
  if (summaryPending) {
    return 'Grading pending: some criteria still await effective scores.';
  }
  return null;
}

function ScoreTrialCard({
  trial,
  participantLabel,
  precedence,
  hasCriteria,
  onGrade,
  grading,
  onOverride,
}: {
  trial: EvalTrialScoresView;
  participantLabel: string;
  precedence: readonly string[];
  hasCriteria: boolean;
  onGrade: () => void;
  grading: boolean;
  onOverride: (criterionKey: string) => void;
}) {
  const pending = pendingCriteria(trial);
  const effectiveIds = new Set(
    trial.summary.criteria
      .map((criterion) => criterion.effective?.id)
      .filter((id): id is string => Boolean(id)),
  );
  const judgeUnavailable = hasJudgeUnavailable(trial);
  const notice = hasCriteria
    ? pendingNoticeText(pending, judgeUnavailable, trial.summary.pending)
    : null;
  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card/50 p-3"
      data-testid={`eval-score-trial-${trial.trialId}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">{participantLabel}</span>
        <span className="text-muted-foreground text-xs">
          case <span className="font-mono">{trial.caseId}</span> · repeat {trial.repeatIndex}
        </span>
        <Badge variant="outline" className={summaryClass(trial, hasCriteria)}>
          {summaryLabel(trial, hasCriteria)}
        </Badge>
        <span className="text-muted-foreground text-xs">
          score{' '}
          <span className="font-medium text-foreground">
            {trial.summary.score === null ? '—' : trial.summary.score.toFixed(2)}
          </span>
        </span>
        <span className="min-w-0 flex-1" />
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={grading || !trial.runId || !hasCriteria}
          title={gradeButtonTitle(hasCriteria, trial.runId)}
          onClick={onGrade}
        >
          {grading ? 'Grading…' : 'Grade / regrade'}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!trial.runId}
          onClick={() => onOverride('__overall__')}
        >
          Overall override
        </Button>
      </div>
      {notice ? (
        <div className="rounded-md border border-status-warn/30 bg-status-warn/5 px-2.5 py-1.5 text-status-warn text-xs">
          {notice}
        </div>
      ) : null}
      <div className="text-[11px] text-muted-foreground">
        Effective precedence: {precedence.join(' → ')} · human overrides are append-only and take
        precedence by default.
      </div>
      <EvalCriteriaEffective
        criteria={trial.summary.criteria}
        onOverride={(criterionKey) => onOverride(criterionKey)}
      />
      <details className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-1.5">
        <summary className="cursor-pointer text-muted-foreground text-xs">
          All score rows ({trial.scores.length})
        </summary>
        <div className="mt-1.5">
          <EvalScoreRows scores={trial.scores} effectiveIds={effectiveIds} />
        </div>
      </details>
    </div>
  );
}

export function EvalScoresTab({
  orgId,
  benchId,
  snapshot,
  report,
  verdictSaving,
  onSaveVerdict,
}: {
  orgId: string;
  benchId: string;
  snapshot: EvalBenchSnapshot;
  report: EvalExperimentReport;
  verdictSaving: boolean;
  onSaveVerdict: (body: SetEvalVerdictBody) => void;
}) {
  const scoresQuery = useQuery(evalBenchScoresQuery(orgId, benchId, true));
  const grade = useGradeEvalTrial(orgId, benchId);
  const [editorTarget, setEditorTarget] = useState<{
    trial: EvalTrialScoresView;
    participantLabel: string;
    criterionKey: string;
  } | null>(null);
  const precedence = report.suite?.definition.scoring.precedence ?? DEFAULT_PRECEDENCE;
  const hasCriteria = reportHasCriteria(report);
  const labels = new Map(
    snapshot.participants.map((participant) => [participant.id, participant.label]),
  );
  const trials = scoresQuery.data?.trials ?? [];
  const sortedTrials = [...trials].sort((left, right) => {
    const participantCompare = left.participantId.localeCompare(right.participantId);
    if (participantCompare !== 0) {
      return participantCompare;
    }
    const caseCompare = left.caseId.localeCompare(right.caseId);
    return caseCompare !== 0 ? caseCompare : left.repeatIndex - right.repeatIndex;
  });

  const gradeTrial = (trialId: string) => {
    grade.mutate(trialId, {
      onSuccess: (result) => {
        toast.add({
          title: result.gradedCount > 0 ? 'Trial graded' : 'Nothing to grade',
          description: `Graded ${result.gradedCount}, skipped ${result.skippedCount}`,
        });
      },
      onError: (caught: unknown) => {
        toast.add({
          title: 'Could not grade trial',
          description: caught instanceof Error ? caught.message : 'Request failed',
        });
      },
    });
  };

  return (
    <div className="flex flex-col gap-4" data-testid="eval-scores-tab">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/10 px-3 py-2 text-xs">
        <span className="font-medium">Scores & precedence</span>
        <span className="text-muted-foreground">
          {precedence.join(' → ')} · human overrides are append-only and take precedence by default.
        </span>
        {hasCriteria && report.pendingGrades.length > 0 ? (
          <Badge variant="outline" className="border-status-warn/30 text-status-warn">
            {report.pendingGrades.length} trial
            {report.pendingGrades.length === 1 ? '' : 's'} pending grades
          </Badge>
        ) : null}
      </div>
      {!hasCriteria ? (
        <p className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 text-muted-foreground text-xs">
          {NO_CRITERIA_HINT}
        </p>
      ) : null}
      {scoresQuery.isPending ? (
        <div className="flex items-center justify-center py-8 text-muted-foreground">
          <Spinner className="size-4" />
        </div>
      ) : null}
      {scoresQuery.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-destructive text-sm" role="alert">
            Could not load scores: {scoresQuery.error.message}
          </p>
          <Button variant="outline" size="xs" onClick={() => void scoresQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : null}
      {scoresQuery.isSuccess && sortedTrials.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No trials are planned or scored yet. Start the experiment to create trials.
        </p>
      ) : null}
      {sortedTrials.length > 0 ? (
        <div className="flex flex-col gap-3">
          {sortedTrials.map((trial) => (
            <ScoreTrialCard
              key={trial.trialId}
              trial={trial}
              participantLabel={labels.get(trial.participantId) ?? 'Participant'}
              precedence={precedence}
              hasCriteria={hasCriteria}
              grading={grade.isPending && grade.variables === trial.trialId}
              onGrade={() => gradeTrial(trial.trialId)}
              onOverride={(criterionKey) =>
                setEditorTarget({
                  trial,
                  participantLabel: labels.get(trial.participantId) ?? 'Participant',
                  criterionKey,
                })
              }
            />
          ))}
        </div>
      ) : null}
      <EvalVerdictPanel snapshot={snapshot} saving={verdictSaving} onSave={onSaveVerdict} />
      {editorTarget ? (
        <EvalScoreEditor
          key={`${editorTarget.trial.trialId}-${editorTarget.criterionKey}`}
          orgId={orgId}
          benchId={benchId}
          trial={editorTarget.trial}
          participantLabel={editorTarget.participantLabel}
          initialCriterionKey={editorTarget.criterionKey}
          onClose={() => setEditorTarget(null)}
        />
      ) : null}
    </div>
  );
}
