import type { EvalBench, EvalBenchSnapshot } from '@harnesys/contracts';
import {
  BarChart3Icon,
  CopyIcon,
  FlaskConicalIcon,
  LayoutGridIcon,
  LinkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { benchStatusBadgeClass, benchStatusLabel, verdictSummaryText } from '../model/eval-format';
import { EvalPromptBlock } from './eval-prompt-block';

export type EvalBenchViewMode = 'board' | 'results';

function benchSubtitle(bench: EvalBench, participantCount: number): string {
  const participantLabel = `${participantCount} ${participantCount === 1 ? 'participant' : 'participants'}`;
  const repeats = `${bench.repeatCount} repeat${bench.repeatCount === 1 ? '' : 's'}`;
  let base: string;
  if (bench.suite) {
    const caseCount = bench.suite.definition.cases.length;
    base = `${participantLabel} · suite ${bench.suite.definition.name} · ${caseCount} case${caseCount === 1 ? '' : 's'} · ${repeats}`;
  } else {
    base = `${participantLabel} · same prompt for every participant${bench.repeatCount > 1 ? ` · ${repeats}` : ''}`;
  }
  return bench.status === 'running' ? `${base} · participants locked while runs are active` : base;
}

export function EvalBenchHeader({
  snapshot,
  view,
  onViewChange,
  isFetching,
  starting,
  rerunning,
  cancelling,
  onRefresh,
  onCopyLink,
  onStart,
  onRerun,
  onCancel,
  onAddColumn,
  onRename,
  onDuplicate,
  onEditPrompt,
  onReset,
  onDelete,
}: {
  snapshot: EvalBenchSnapshot;
  view: EvalBenchViewMode;
  onViewChange: (view: EvalBenchViewMode) => void;
  isFetching: boolean;
  starting: boolean;
  rerunning: boolean;
  cancelling: boolean;
  onRefresh: () => void;
  onCopyLink: () => void;
  onStart: () => void;
  onRerun: () => void;
  onCancel: () => void;
  onAddColumn: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onEditPrompt: () => void;
  onReset: () => void;
  onDelete: () => void;
}) {
  const { bench, participants } = snapshot;
  const running = bench.status === 'running';
  const hasParticipants = participants.length > 0;
  const hasUnrunParticipant = participants.some((participant) => participant.runs.length === 0);
  const hasRuns =
    participants.some((participant) => participant.runs.length > 0) ||
    (snapshot.experiment?.trialCount ?? 0) > 0;

  let primaryAction: ReactNode = null;
  if (running) {
    primaryAction = (
      <Button
        variant="outline"
        size="sm"
        disabled={cancelling}
        title="Cancel all active runs"
        data-testid="eval-cancel-bench"
        onClick={onCancel}
      >
        <SquareIcon />
        {cancelling ? 'Cancelling…' : 'Cancel all'}
      </Button>
    );
  } else if (hasParticipants && hasUnrunParticipant) {
    primaryAction = (
      <Button
        size="sm"
        disabled={starting}
        title="Run every participant that has no run yet"
        data-testid="eval-start-all"
        onClick={onStart}
      >
        <PlayIcon />
        {starting ? 'Starting…' : 'Run all'}
      </Button>
    );
  } else if (hasParticipants) {
    primaryAction = (
      <Button
        size="sm"
        disabled={rerunning}
        title="Run every participant again"
        data-testid="eval-start-all"
        onClick={onRerun}
      >
        <PlayIcon />
        {rerunning ? 'Starting…' : 'Run all again'}
      </Button>
    );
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
            {bench.verdict.outcome !== 'pending' ? (
              <Badge
                variant="outline"
                className="border-status-ok/30 bg-status-ok/10 text-status-ok"
                title="Current verdict"
              >
                {bench.verdict.outcome === 'winner' && bench.verdict.winnerParticipantId
                  ? `Winner · ${participants.find((participant) => participant.id === bench.verdict.winnerParticipantId)?.label ?? 'selected'}`
                  : verdictSummaryText(bench.verdict.outcome)}
              </Badge>
            ) : null}
          </span>
        }
        subtitle={benchSubtitle(bench, participants.length)}
        actions={
          <>
            {primaryAction}
            <Button
              variant={!hasParticipants && !running ? 'default' : 'outline'}
              size="sm"
              disabled={running}
              title={
                running
                  ? 'Wait for active runs to finish before adding participants'
                  : 'Add a participant to compare'
              }
              data-testid="eval-add-column-open"
              onClick={onAddColumn}
            >
              <PlusIcon />
              Add participant
            </Button>
            <Button
              variant="outline"
              size="sm"
              data-testid={view === 'results' ? 'eval-board-open' : 'eval-results-open'}
              onClick={() => onViewChange(view === 'results' ? 'board' : 'results')}
            >
              {view === 'results' ? <LayoutGridIcon /> : <BarChart3Icon />}
              {view === 'results' ? 'Board' : 'Results'}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Eval actions"
                    aria-label="Eval actions"
                    data-testid="eval-bench-menu"
                  />
                }
              >
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {!running ? (
                  <>
                    <DropdownMenuItem onClick={onRename}>
                      <PencilIcon className="size-3.5" />
                      Rename eval…
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onDuplicate}>
                      <CopyIcon className="size-3.5" />
                      Duplicate eval
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuItem onClick={onCopyLink}>
                  <LinkIcon className="size-3.5" />
                  Copy results link
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isFetching} onClick={onRefresh}>
                  <RefreshCwIcon className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                  {isFetching ? 'Refreshing…' : 'Refresh'}
                </DropdownMenuItem>
                {hasRuns && !running ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      data-testid="eval-reset-open"
                      onClick={onReset}
                    >
                      <RotateCcwIcon className="size-3.5" />
                      Clear runs…
                    </DropdownMenuItem>
                  </>
                ) : null}
                {!running ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      data-testid="eval-delete-open"
                      onClick={onDelete}
                    >
                      <Trash2Icon className="size-3.5" />
                      Delete eval…
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {view === 'board' ? <EvalPromptBlock bench={bench} onEditPrompt={onEditPrompt} /> : null}
    </>
  );
}
