import type { EvalBench, EvalBenchSnapshot } from '@harnesys/contracts';
import {
  BarChart3Icon,
  CopyIcon,
  FlaskConicalIcon,
  LayoutGridIcon,
  LockIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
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

function promptLockReasonFor(bench: EvalBench): string | null {
  if (bench.suite !== null) {
    return 'Prompts come from suite cases for this eval.';
  }
  if (bench.status !== 'draft' || bench.startedAt !== null) {
    return 'The prompt is locked after runs start.';
  }
  return null;
}

function promptIsLong(prompt: string): boolean {
  return prompt.length > 180 || prompt.includes('\n');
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
  const [promptExpanded, setPromptExpanded] = useState(false);
  const running = bench.status === 'running';
  const hasParticipants = participants.length > 0;
  const hasUnrunParticipant = participants.some((participant) => participant.runs.length === 0);
  const hasRuns =
    participants.some((participant) => participant.runs.length > 0) ||
    (snapshot.experiment?.trialCount ?? 0) > 0;
  const promptLocked = promptLockReasonFor(bench) !== null;
  const promptLockReason = promptLockReasonFor(bench);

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
                {verdictSummaryText(bench.verdict.outcome)}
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
      {view === 'board' ? (
        <section
          className="flex shrink-0 items-start gap-2 border-border/40 border-b bg-muted/20 px-3 py-2"
          data-testid="eval-prompt-block"
        >
          {bench.suite !== null ? (
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                Suite
              </span>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium text-foreground/90">
                  {bench.suite.definition.name}
                </span>
                <Badge variant="outline" className="text-[10px]">
                  {bench.suite.definition.cases.length} case
                  {bench.suite.definition.cases.length === 1 ? '' : 's'}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  {bench.repeatCount} repeat{bench.repeatCount === 1 ? '' : 's'}
                </Badge>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <LockIcon className="size-3" />
                Prompts come from suite cases. Rename this eval from the ⋯ menu.
              </span>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                Prompt
              </span>
              <p
                className={
                  promptExpanded
                    ? 'max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-foreground/90 text-xs leading-relaxed'
                    : 'line-clamp-2 whitespace-pre-wrap break-words text-foreground/90 text-xs leading-relaxed'
                }
              >
                {bench.prompt}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {promptIsLong(bench.prompt) ? (
                  <button
                    type="button"
                    className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    onClick={() => setPromptExpanded((value) => !value)}
                  >
                    {promptExpanded ? 'Show less' : 'Show more'}
                  </button>
                ) : null}
                {promptLocked && promptLockReason ? (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                    data-testid="eval-prompt-lock-reason"
                  >
                    <LockIcon className="size-3" />
                    {promptLockReason}
                  </span>
                ) : null}
              </div>
            </div>
          )}
          {bench.suite === null ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={promptLocked}
              title={promptLocked ? (promptLockReason ?? 'Prompt is locked') : 'Edit prompt'}
              aria-label="Edit prompt"
              data-testid="eval-prompt-edit"
              onClick={onEditPrompt}
            >
              <PencilIcon className="size-3.5" />
            </Button>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
