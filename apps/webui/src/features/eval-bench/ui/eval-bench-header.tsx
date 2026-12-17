import type { EvalBench, EvalBenchSnapshot } from '@harnesys/contracts';
import {
  BarChart3Icon,
  FlaskConicalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ScaleIcon,
  SquareIcon,
} from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { benchStatusBadgeClass, benchStatusLabel, verdictSummaryText } from '../model/eval-format';

function benchSubtitle(bench: EvalBench, participantCount: number): string {
  const columns = `${participantCount} ${participantCount === 1 ? 'column' : 'columns'}`;
  const repeats = `${bench.repeatCount} repeat${bench.repeatCount === 1 ? '' : 's'}`;
  if (bench.suite) {
    const caseCount = bench.suite.definition.cases.length;
    return `${columns} · suite ${bench.suite.definition.name} · ${caseCount} case${caseCount === 1 ? '' : 's'} · ${repeats}`;
  }
  return `${columns} · same prompt for every column${bench.repeatCount > 1 ? ` · ${repeats}` : ''}`;
}

function resetButtonTitle(running: boolean, hasRuns: boolean): string {
  if (running) {
    return 'Wait for active runs to finish before resetting';
  }
  if (hasRuns) {
    return 'Clear runs and return this test to Draft';
  }
  return 'No runs to reset';
}

function startButtonTitle(running: boolean, hasParticipants: boolean, hasUnrun: boolean): string {
  if (running) {
    return 'Test is running';
  }
  if (!hasParticipants) {
    return 'Add a column before starting';
  }
  if (!hasUnrun) {
    return 'Every column already has a run';
  }
  return 'Start all columns without a run';
}

export function EvalBenchHeader({
  snapshot,
  isFetching,
  starting,
  cancelling,
  onRefresh,
  onStart,
  onCancel,
  onAddColumn,
  onResults,
  onVerdict,
  onEditPrompt,
  onReset,
}: {
  snapshot: EvalBenchSnapshot;
  isFetching: boolean;
  starting: boolean;
  cancelling: boolean;
  onRefresh: () => void;
  onStart: () => void;
  onCancel: () => void;
  onAddColumn: () => void;
  onResults: () => void;
  onVerdict: () => void;
  onEditPrompt: () => void;
  onReset: () => void;
}) {
  const { bench, participants } = snapshot;
  const running = bench.status === 'running';
  const hasParticipants = participants.length > 0;
  const hasUnrunParticipant = participants.some((participant) => participant.runs.length === 0);
  const canStart = !running && hasParticipants && hasUnrunParticipant && !starting;
  const hasRuns =
    participants.some((participant) => participant.runs.length > 0) ||
    (snapshot.experiment?.trialCount ?? 0) > 0;
  const canReset = !running && hasRuns;
  const promptLocked = bench.suite !== null || bench.status !== 'draft' || bench.startedAt !== null;
  let promptLockReason = '';
  if (bench.suite !== null) {
    promptLockReason = 'Prompts come from suite cases for this test.';
  } else if (promptLocked) {
    promptLockReason = 'Prompt is locked after runs start.';
  }

  return (
    <>
      <PageHeader
        icon={
          <PageHeaderIcon>
            <FlaskConicalIcon />
          </PageHeaderIcon>
        }
        title={bench.title}
        badge={
          <span className="flex shrink-0 items-center gap-1.5">
            <Badge variant="outline" className={benchStatusBadgeClass(bench.status)}>
              {benchStatusLabel(bench.status)}
            </Badge>
            <Badge
              variant="outline"
              className={
                bench.verdict.outcome === 'pending'
                  ? 'text-muted-foreground'
                  : 'border-status-ok/30 bg-status-ok/10 text-status-ok'
              }
              title="Current verdict"
            >
              {verdictSummaryText(bench.verdict.outcome)}
            </Badge>
          </span>
        }
        subtitle={benchSubtitle(bench, participants.length)}
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Refresh test snapshot"
              aria-label="Refresh test snapshot"
              disabled={isFetching}
              onClick={onRefresh}
            >
              <RefreshCwIcon className={isFetching ? 'animate-spin' : undefined} />
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={running}
              title={running ? 'Wait for running columns to finish before adding' : 'Add a column'}
              data-testid="eval-add-column-open"
              onClick={onAddColumn}
            >
              <PlusIcon />
              Add column
            </Button>
            <Button variant="outline" size="sm" data-testid="eval-verdict-open" onClick={onVerdict}>
              <ScaleIcon />
              Verdict
            </Button>
            <Button variant="outline" size="sm" data-testid="eval-results-open" onClick={onResults}>
              <BarChart3Icon />
              Results
            </Button>
            <Button
              size="sm"
              disabled={!canStart}
              title={startButtonTitle(running, hasParticipants, hasUnrunParticipant)}
              data-testid="eval-start-all"
              onClick={onStart}
            >
              <PlayIcon />
              {starting ? 'Starting…' : 'Start all'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!canReset}
              title={resetButtonTitle(running, hasRuns)}
              data-testid="eval-reset-open"
              onClick={onReset}
            >
              <RotateCcwIcon />
              Reset
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!running || cancelling}
              title={running ? 'Cancel all active columns' : 'No columns are running'}
              data-testid="eval-cancel-bench"
              onClick={onCancel}
            >
              <SquareIcon />
              {cancelling ? 'Cancelling…' : 'Cancel test'}
            </Button>
          </>
        }
      />
      <section
        className="flex shrink-0 items-start gap-2 border-border/40 border-b bg-muted/20 px-3 py-2"
        data-testid="eval-prompt-block"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Prompt
          </span>
          <p className="max-h-16 overflow-y-auto whitespace-pre-wrap break-words text-foreground/90 text-xs leading-relaxed">
            {bench.prompt}
          </p>
          {bench.suite !== null ? (
            <span className="text-[11px] text-muted-foreground">
              Suite: {bench.suite.definition.name} — prompts come from suite cases.
            </span>
          ) : null}
        </div>
        <span title={promptLocked ? promptLockReason : 'Edit prompt and title'}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={promptLocked}
            title={promptLocked ? promptLockReason : 'Edit prompt and title'}
            aria-label="Edit prompt and title"
            data-testid="eval-prompt-edit"
            onClick={onEditPrompt}
          >
            <PencilIcon className="size-3.5" />
          </Button>
        </span>
      </section>
    </>
  );
}
