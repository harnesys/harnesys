import type { EvalBenchSummary } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  AwardIcon,
  FlaskConicalIcon,
  LayersIcon,
  ListChecksIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { benchStatusLabel } from '@/features/eval-bench/model/eval-format';
import {
  evalBenchesQuery,
  evalBenchesQueryKey,
  evalBenchQueryKey,
  setEvalBenchArchived,
} from '@/shared/api/eval-bench';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot } from '@/shared/ui/status-dot';
import { toast } from '@/shared/ui/toast';
import { useEvalsFilter } from '../model/evals-filter.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { ArchivedSidebarSection } from './archived-sidebar-section';
import { EvalThreadsSection } from './eval-threads-section';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

export function EvalsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  return (
    <MenuWithSearch orgId={orgId} onNew={() => orgId && void navigate(studioPath.evalNew(orgId))} />
  );
}

function MenuWithSearch({ orgId, onNew }: { orgId: string; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  const query = useSectionSearchStore((state) => state.queries.evals);
  const toggleSearch = useSectionSearchStore((state) => state.toggleOpen);
  const showArchived = useEvalsFilter((state) => state.showArchived);
  const toggleShowArchived = useEvalsFilter((state) => state.toggleShowArchived);
  if (!orgId) {
    return null;
  }
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            title="Evals actions"
            aria-label="Evals actions"
            data-testid="evals-section-menu"
          />
        }
      >
        <MoreHorizontalIcon className="size-3.5 text-sidebar-foreground/60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem
          data-testid="evals-menu-search"
          onClick={() => {
            setOpen(false);
            if (!query) {
              toggleSearch('evals');
            }
          }}
        >
          <SearchIcon className="size-3" />
          Search evals
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="evals-menu-create"
          onClick={() => {
            setOpen(false);
            onNew();
          }}
        >
          <PlusIcon className="size-3" />
          New eval
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="evals-menu-presets"
          render={<Link to={studioPath.evalPresets(orgId)} />}
        >
          <ListChecksIcon className="size-3" />
          Presets
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="evals-menu-suites"
          render={<Link to={studioPath.evalSuites(orgId)} />}
        >
          <LayersIcon className="size-3" />
          Suites
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="evals-menu-scorecards"
          render={<Link to={studioPath.evalScorecards(orgId)} />}
        >
          <AwardIcon className="size-3" />
          Scorecards
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSwitchItem
          checked={showArchived}
          onCheckedChange={toggleShowArchived}
          data-testid="evals-show-archived"
        >
          Archived
        </DropdownMenuSwitchItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function EvalBenchRow({
  bench,
  selected,
  onToggleArchive,
  onOpen,
}: {
  bench: EvalBenchSummary;
  selected: boolean;
  onToggleArchive: () => void;
  onOpen: () => void;
}) {
  const running = bench.status === 'running';
  const archived = (bench.archivedAt ?? null) !== null;
  let archiveTitle = 'Archive eval';
  if (archived) {
    archiveTitle = 'Restore eval';
  } else if (running) {
    archiveTitle = 'Cancel active runs before archiving';
  }
  return (
    <SidebarCardRow
      testId={`eval-bench-row-${bench.id}`}
      selected={selected}
      archived={archived}
      dataAttributes={{
        'data-active-eval': running ? 'true' : 'false',
        'data-archived': archived ? 'true' : 'false',
      }}
      leading={
        <span className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400">
          <FlaskConicalIcon className="size-4" />
          {running ? (
            <span
              className="absolute -top-0.5 -left-0.5 flex"
              data-testid={`eval-bench-active-${bench.id}`}
            >
              <StatusDot tone="live" label="Eval running" className="size-2 ring-2 ring-sidebar" />
            </span>
          ) : null}
        </span>
      }
      title={bench.title}
      meta={<span className={running ? 'text-live' : undefined}>{evalMeta(bench)}</span>}
      actions={
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={!archived && running}
          title={archiveTitle}
          aria-label={archived ? 'Restore eval' : 'Archive eval'}
          data-testid={
            archived ? `eval-bench-restore-${bench.id}` : `eval-bench-archive-${bench.id}`
          }
          onClick={(event) => {
            event.stopPropagation();
            onToggleArchive();
          }}
        >
          {archived ? (
            <ArchiveRestoreIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
          ) : (
            <ArchiveIcon className="size-3.5 text-sidebar-foreground/50 group-hover:button:text-sidebar-foreground" />
          )}
        </Button>
      }
      onClick={onOpen}
    />
  );
}

function evalMeta(bench: EvalBenchSummary): string {
  const panes = `${bench.participantCount} ${bench.participantCount === 1 ? 'participant' : 'participants'}`;
  return `${benchStatusLabel(bench.status)} · ${panes}`;
}

export function EvalsSection({
  activeThreadId,
  onSelectDone,
}: {
  activeThreadId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const showArchived = useEvalsFilter((state) => state.showArchived);
  const benchesExpanded = useEvalsFilter((state) => state.benchesExpanded);
  const toggleBenchesExpanded = useEvalsFilter((state) => state.toggleBenchesExpanded);
  const benchesQuery = useQuery({
    ...evalBenchesQuery(orgId, { includeArchived: showArchived }),
    enabled: Boolean(orgId),
  });
  const query = useSectionSearchStore((state) => state.queries.evals);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const items = benchesQuery.data?.items ?? [];
  const activeItems = items.filter((bench) => (bench.archivedAt ?? null) === null);
  const archivedItems = items.filter((bench) => (bench.archivedAt ?? null) !== null);
  const visible = activeItems.filter((bench) => matchesSectionSearch(query, bench.title));
  const visibleArchived = archivedItems.filter((bench) => matchesSectionSearch(query, bench.title));
  const toggleArchive = async (bench: EvalBenchSummary) => {
    const archived = (bench.archivedAt ?? null) !== null;
    try {
      const snapshot = await setEvalBenchArchived(orgId, bench.id, !archived);
      queryClient.setQueryData(evalBenchQueryKey(orgId, bench.id), snapshot);
      await queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    } catch (error) {
      toast.add({
        title: archived ? 'Could not restore eval' : 'Could not archive eval',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    }
  };

  let content: ReactNode;
  if (benchesQuery.isError) {
    content = <SidebarEmpty title="Failed to load evals" testId="evals-error" />;
  } else if (benchesQuery.isPending) {
    content = (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  } else if (items.length === 0) {
    content = (
      <SidebarEmpty
        title="No evals yet"
        hint="Compare agents and external runners side by side."
        icon={FlaskConicalIcon}
        actionLabel="New eval"
        onAction={() => orgId && void navigate(studioPath.evalNew(orgId))}
        testId="evals-empty"
      />
    );
  } else {
    content = (
      <>
        {visible.length === 0 && visibleArchived.length === 0 ? (
          <SectionSearchEmpty onClear={() => setQuery('evals', '')} testId="evals-search-empty" />
        ) : null}
        {visible.map((bench) => (
          <EvalBenchRow
            key={bench.id}
            bench={bench}
            selected={location.pathname === studioPath.eval(orgId, bench.id)}
            onToggleArchive={() => void toggleArchive(bench)}
            onOpen={() => {
              if (!orgId) {
                return;
              }
              void navigate(studioPath.eval(orgId, bench.id));
              onSelectDone();
            }}
          />
        ))}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2 pb-1">
      <SectionSearch
        section="evals"
        value={query}
        onValueChange={(value) => setQuery('evals', value)}
        label="Search evals"
        testId="evals-search"
      />
      <div className="flex min-w-0 flex-col gap-0.5" data-testid="evals-benches-section">
        <SidebarGroupHeader
          expanded={benchesExpanded}
          onToggle={toggleBenchesExpanded}
          icon={<FlaskConicalIcon />}
          label="Evals"
          count={activeItems.length > 0 ? activeItems.length : undefined}
          toggleTestId="evals-benches-toggle"
        />
        {benchesExpanded ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">{content}</div>
            <ArchivedSidebarSection count={visibleArchived.length} testId="evals-archived-section">
              {visibleArchived.map((bench) => (
                <EvalBenchRow
                  key={bench.id}
                  bench={bench}
                  selected={location.pathname === studioPath.eval(orgId, bench.id)}
                  onToggleArchive={() => void toggleArchive(bench)}
                  onOpen={() => {
                    if (!orgId) {
                      return;
                    }
                    void navigate(studioPath.eval(orgId, bench.id));
                    onSelectDone();
                  }}
                />
              ))}
            </ArchivedSidebarSection>
          </div>
        ) : null}
      </div>
      {benchesQuery.isSuccess && items.length > 0 ? (
        <EvalThreadsSection
          benches={items}
          activeThreadId={activeThreadId}
          onSelectDone={onSelectDone}
        />
      ) : null}
    </div>
  );
}
