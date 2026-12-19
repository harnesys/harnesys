import type { EvalBench, EvalBenchSnapshot } from '@harnesys/contracts';
import { BarChart3Icon, FlaskConicalIcon, LayoutGridIcon, PlusIcon } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { benchStatusBadgeClass, benchStatusLabel, verdictSummaryText } from '../model/eval-format';
import { EvalBenchMenu, EvalBenchPrimaryAction } from './eval-bench-header-actions';
import { EvalPromptBlock } from './eval-prompt-block';

export type EvalBenchViewMode = 'board' | 'results';

function addParticipantTitle(archived: boolean, running: boolean): string {
  if (archived) {
    return 'Restore this eval before changing it';
  }
  if (running) {
    return 'Wait for active runs to finish before adding participants';
  }
  return 'Add a participant to compare';
}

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
  onDuplicate,
  onEditPrompt,
  onReset,
  onDelete,
  archiving,
  onArchive,
  onRestore,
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
  onDuplicate: () => void;
  onEditPrompt: () => void;
  onReset: () => void;
  onDelete: () => void;
  archiving: boolean;
  onArchive: () => void;
  onRestore: () => void;
}) {
  const { bench, participants } = snapshot;
  const running = bench.status === 'running';
  const archived = (bench.archivedAt ?? null) !== null;
  const hasParticipants = participants.length > 0;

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
            {archived ? (
              <Badge
                variant="outline"
                className="text-muted-foreground"
                data-testid="eval-archived-badge"
              >
                Archived
              </Badge>
            ) : null}
          </span>
        }
        subtitle={benchSubtitle(bench, participants.length)}
        actions={
          <>
            <EvalBenchPrimaryAction
              snapshot={snapshot}
              starting={starting}
              rerunning={rerunning}
              cancelling={cancelling}
              archiving={archiving}
              onStart={onStart}
              onRerun={onRerun}
              onCancel={onCancel}
              onRestore={onRestore}
            />
            <Button
              variant={!hasParticipants && !running && !archived ? 'default' : 'outline'}
              size="sm"
              disabled={running || archived}
              title={addParticipantTitle(archived, running)}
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
            <EvalBenchMenu
              snapshot={snapshot}
              isFetching={isFetching}
              onRefresh={onRefresh}
              onCopyLink={onCopyLink}
              onDuplicate={onDuplicate}
              onReset={onReset}
              onDelete={onDelete}
              onArchive={onArchive}
              onRestore={onRestore}
            />
          </>
        }
      />
      {view === 'board' ? <EvalPromptBlock bench={bench} onEditPrompt={onEditPrompt} /> : null}
    </>
  );
}
