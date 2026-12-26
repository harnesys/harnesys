import type { EvalBench, EvalBenchSnapshot } from '@harnesys/contracts';
import { BarChart3Icon, FlaskConicalIcon, LayoutGridIcon, PlusIcon } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { benchStatusBadgeClass, benchStatusLabel, verdictSummaryText } from '../model/eval-format';
import { evalBenchHeaderActions } from './eval-bench-header-actions';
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
  const benchActions = evalBenchHeaderActions({
    snapshot,
    isFetching,
    starting,
    rerunning,
    cancelling,
    archiving,
    onRefresh,
    onCopyLink,
    onStart,
    onRerun,
    onCancel,
    onDuplicate,
    onReset,
    onDelete,
    onArchive,
    onRestore,
  });
  const menu = [
    ...benchActions.filter((action) => (action.section ?? 'primary') === 'primary'),
    {
      id: 'add-participant',
      label: 'Add participant',
      icon: <PlusIcon />,
      testId: 'eval-add-column-open',
      section: 'primary' as const,
      toolbar: 'button' as const,
      variant:
        !hasParticipants && !running && !archived ? ('default' as const) : ('outline' as const),
      disabled: running || archived,
      onClick: onAddColumn,
    },
    {
      id: 'toggle-view',
      label: view === 'results' ? 'Board' : 'Results',
      icon: view === 'results' ? <LayoutGridIcon /> : <BarChart3Icon />,
      testId: view === 'results' ? 'eval-board-open' : 'eval-results-open',
      section: 'primary' as const,
      toolbar: 'button' as const,
      variant: 'outline' as const,
      onClick: () => onViewChange(view === 'results' ? 'board' : 'results'),
    },
    ...benchActions.filter((action) => (action.section ?? 'primary') !== 'primary'),
  ];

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
        menu={menu}
      />
      {view === 'board' ? <EvalPromptBlock bench={bench} onEditPrompt={onEditPrompt} /> : null}
    </>
  );
}
