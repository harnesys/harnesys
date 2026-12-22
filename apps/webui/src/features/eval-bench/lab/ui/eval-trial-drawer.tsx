import type {
  EvalExperimentReport,
  EvalRunView,
  EvalScoreView,
  EvalTrialReport,
} from '@harnesys/contracts';
import { ExternalLinkIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Markdown } from '@/shared/ui/markdown';
import {
  formatStatsCost,
  formatStatsTokens,
  formatWallTime,
  runStatusBadgeClass,
  runStatusLabel,
} from '../../model/eval-format';
import {
  outcomeClass,
  outcomeLabel,
  reportHasCriteria,
  trialOutcome,
} from '../model/eval-view-model';
import { EvalArtifactList } from './eval-artifact-diff';
import { EvalDiagnosisView } from './eval-diagnosis-view';
import { EvalCriteriaEffective, EvalScoreRows } from './eval-score-rows';
import { EvalTraceTimeline } from './eval-trace-timeline';
import { EvalTrialActions } from './eval-trial-actions';

interface TrialDrawerContext {
  trial: EvalTrialReport;
  participantLabel: string;
  runs: EvalRunView[];
  scoreRows: EvalScoreView[];
  effectiveIds: Set<string>;
  hasCriteria: boolean;
}

function drawerContext(report: EvalExperimentReport, trialId: string): TrialDrawerContext | null {
  const trial = report.trials.find((entry) => entry.trial.id === trialId);
  if (!trial) {
    return null;
  }
  const participant = report.participants.find((entry) => entry.id === trial.trial.participantId);
  let runs = [...trial.runs].sort((left, right) => left.attempt - right.attempt);
  if (runs.length === 0 && trial.trial.latestRun) {
    runs = [trial.trial.latestRun];
  }
  const scoreRows = report.scores.filter((score) => score.trialId === trial.trial.id);
  const effectiveIds = new Set<string>();
  for (const criterion of trial.scores.criteria) {
    if (criterion.effective) {
      effectiveIds.add(criterion.effective.id);
    }
  }
  return {
    trial,
    participantLabel: participant?.label ?? trial.trial.participantId,
    runs,
    scoreRows,
    effectiveIds,
    hasCriteria: reportHasCriteria(report),
  };
}

function DrawerSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{title}</h3>
      {children}
    </section>
  );
}

function RunAttemptCard({ orgId, run }: { orgId: string; run: EvalRunView }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-card/50 px-2.5 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Attempt {run.attempt}</span>
        <Badge variant="outline" className={runStatusBadgeClass(run.status)}>
          {runStatusLabel(run.status)}
        </Badge>
        <span className="text-muted-foreground">
          {formatWallTime(run.wallTimeMs ?? run.stats.wallTimeMs)}
        </span>
        <span className="text-muted-foreground">{formatStatsTokens(run.stats)}</span>
        <span className="text-muted-foreground">
          {run.stats.toolCalls} tools · {run.stats.toolErrors} errors
        </span>
        <span className="text-muted-foreground">{formatStatsCost(run.stats)}</span>
        <span className="min-w-0 flex-1" />
        {run.threadId ? (
          <Button
            variant="ghost"
            size="xs"
            nativeButton={false}
            render={<Link to={studioPath.thread(orgId, orgId, run.threadId)} />}
            title="Open the thread created for this attempt"
          >
            <ExternalLinkIcon />
            Thread
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
        <span>Created {relativeTimeText(run.createdAt)}</span>
        {run.startedAt ? <span>Started {relativeTimeText(run.startedAt)}</span> : null}
        {run.endedAt ? <span>Ended {relativeTimeText(run.endedAt)}</span> : null}
      </div>
      {run.error ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5">
          <div className="font-mono text-[10px] text-destructive">{run.error.code}</div>
          <div className="whitespace-pre-wrap break-words text-destructive/90">
            {run.error.message}
          </div>
        </div>
      ) : null}
      {run.finalText ? (
        <details className="rounded-md border border-border/50 bg-muted/10 px-2 py-1">
          <summary className="cursor-pointer text-muted-foreground">Final text</summary>
          <div className="mt-1 max-h-48 overflow-auto">
            <Markdown text={run.finalText} className="text-xs" />
          </div>
        </details>
      ) : null}
    </div>
  );
}

function ScoreSummaryBadge({
  trial,
  hasCriteria,
}: {
  trial: EvalTrialReport;
  hasCriteria: boolean;
}) {
  if (!hasCriteria) {
    const outcome = trialOutcome(trial, false);
    return (
      <Badge variant="outline" className={outcomeClass(outcome)}>
        {outcomeLabel(outcome)}
      </Badge>
    );
  }
  if (trial.scores.passed === true) {
    return (
      <Badge variant="outline" className="border-status-ok/30 bg-status-ok/10 text-status-ok">
        Passed
      </Badge>
    );
  }
  if (trial.scores.passed === false) {
    return (
      <Badge variant="outline" className="border-destructive/30 bg-destructive/10 text-destructive">
        Failed
      </Badge>
    );
  }
  if (trial.scores.pending) {
    return (
      <Badge variant="outline" className="border-status-warn/30 bg-status-warn/10 text-status-warn">
        Pending grading
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      Ungraded
    </Badge>
  );
}

function TrialDetailBody({
  orgId,
  benchId,
  context,
  pendingCancelId,
  onCancelParticipant,
  onClose,
}: {
  orgId: string;
  benchId: string;
  context: TrialDrawerContext;
  pendingCancelId: string | null;
  onCancelParticipant: (participantId: string) => void;
  onClose: () => void;
}) {
  const { trial, participantLabel, runs, scoreRows, effectiveIds, hasCriteria } = context;
  const titleLabel = participantLabel;
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2 font-medium text-sm">
            <span>Case {trial.trial.caseId}</span>
            <Badge variant="outline">repeat {trial.trial.repeatIndex}</Badge>
            <ScoreSummaryBadge trial={trial} hasCriteria={hasCriteria} />
          </div>
          <p className="text-muted-foreground text-xs">
            {titleLabel} · {trial.trial.runCount} run{trial.trial.runCount === 1 ? '' : 's'}
            {hasCriteria
              ? ` · score ${trial.scores.score === null ? '—' : trial.scores.score.toFixed(2)}`
              : ' · not auto-graded'}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title="Close trial details"
          aria-label="Close trial details"
          onClick={onClose}
        >
          <XIcon className="size-3.5" />
        </Button>
      </div>
      <EvalTrialActions
        orgId={orgId}
        benchId={benchId}
        trial={trial}
        pendingCancelId={pendingCancelId}
        onCancelParticipant={onCancelParticipant}
        hasCriteria={hasCriteria}
      />
      <div className="flex flex-col gap-4">
        <DrawerSection title="Run attempts">
          {runs.length > 0 ? (
            <div className="flex flex-col gap-2">
              {runs.map((run) => (
                <RunAttemptCard key={run.id} orgId={orgId} run={run} />
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground text-xs">No run attempts yet.</p>
          )}
        </DrawerSection>
        <DrawerSection title="Scores & provenance">
          {!hasCriteria ? (
            <p className="text-muted-foreground text-xs">
              Not auto-graded — this eval has no grading criteria.
            </p>
          ) : null}
          <EvalCriteriaEffective criteria={trial.scores.criteria} />
          <EvalScoreRows scores={scoreRows} effectiveIds={effectiveIds} />
        </DrawerSection>
        <DrawerSection title="Diagnosis">
          <EvalDiagnosisView diagnosis={trial.diagnosis} />
        </DrawerSection>
        <DrawerSection title="Artifacts & patch">
          <EvalArtifactList artifacts={trial.artifacts} />
        </DrawerSection>
        <DrawerSection title="Trace timeline">
          <EvalTraceTimeline orgId={orgId} benchId={benchId} trialId={trial.trial.id} />
        </DrawerSection>
      </div>
    </>
  );
}

export function EvalTrialDetail({
  orgId,
  benchId,
  report,
  trialId,
  pendingCancelId,
  onCancelParticipant,
  onClose,
  embedded = false,
}: {
  orgId: string;
  benchId: string;
  report: EvalExperimentReport;
  trialId: string;
  pendingCancelId: string | null;
  onCancelParticipant: (participantId: string) => void;
  onClose: () => void;
  embedded?: boolean;
}) {
  const context = drawerContext(report, trialId);
  if (!context) {
    return <p className="text-muted-foreground text-xs">Trial not found.</p>;
  }
  return (
    <div
      className={
        embedded
          ? 'flex flex-col gap-4'
          : 'flex flex-col gap-4 rounded-xl border border-border/60 bg-card/40 p-3'
      }
      data-testid="eval-trial-detail"
    >
      <TrialDetailBody
        orgId={orgId}
        benchId={benchId}
        context={context}
        pendingCancelId={pendingCancelId}
        onCancelParticipant={onCancelParticipant}
        onClose={onClose}
      />
    </div>
  );
}
