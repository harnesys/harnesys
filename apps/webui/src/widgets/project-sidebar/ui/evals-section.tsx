import type { EvalBenchSummary } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  AwardIcon,
  FlaskConicalIcon,
  LayersIcon,
  ListChecksIcon,
  PlusIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { benchStatusLabel } from '@/features/eval-bench/model/eval-format';
import {
  evalBenchesQuery,
  evalBenchesQueryKey,
  evalBenchQueryKey,
  setEvalBenchArchived,
} from '@/shared/api/eval-bench';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { useEvalsFilter } from '../model/evals-filter.store';
import { RowActivityTrailing } from '../model/row-status';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { EvalThreadsSection } from './eval-threads-section';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroup } from './sidebar-group';
import { SidebarMenu } from './sidebar-menu';
import { SidebarSkeleton } from './sidebar-skeleton';

export function EvalsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const startCreation = () => orgId && void navigate(studioPath.evalNew(orgId));
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Experiments actions', testId: 'evals-section-menu' },
        search: 'evals',
        createAction: {
          label: 'New experiment',
          testId: 'evals-header-create',
          onClick: startCreation,
        },
        sections: [
          {
            id: 'library',
            label: 'Library',
            items: [
              {
                kind: 'action',
                id: 'presets',
                label: 'Presets',
                icon: ListChecksIcon,
                testId: 'evals-menu-presets',
                href: studioPath.evalPresets(orgId),
              },
              {
                kind: 'action',
                id: 'suites',
                label: 'Suites',
                icon: LayersIcon,
                testId: 'evals-menu-suites',
                href: studioPath.evalSuites(orgId),
              },
              {
                kind: 'action',
                id: 'scorecards',
                label: 'Scorecards',
                icon: AwardIcon,
                testId: 'evals-menu-scorecards',
                href: studioPath.evalScorecards(orgId),
              },
            ],
          },
          {
            id: 'actions',
            label: 'Actions',
            items: [
              {
                kind: 'action',
                id: 'new-experiment',
                label: 'New experiment',
                icon: PlusIcon,
                testId: 'evals-menu-create',
                onClick: startCreation,
              },
            ],
          },
        ],
      }}
    />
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
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400">
          <FlaskConicalIcon className="size-4" />
        </span>
      }
      title={bench.title}
      meta={evalMeta(bench)}
      metaRight={
        running ? (
          <RowActivityTrailing activity="running" testId={`eval-bench-active-${bench.id}`} />
        ) : (
          <span className="shrink-0 font-medium text-[11px] text-muted-foreground">
            {benchStatusLabel(bench.status)}
          </span>
        )
      }
      actions={
        <SidebarCardAction
          label={archived ? 'Restore eval' : 'Archive eval'}
          title={archiveTitle}
          icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          disabled={!archived && running}
          data-testid={
            archived ? `eval-bench-restore-${bench.id}` : `eval-bench-archive-${bench.id}`
          }
          onClick={(event) => {
            event.stopPropagation();
            onToggleArchive();
          }}
        />
      }
      onClick={onOpen}
    />
  );
}

function evalMeta(bench: EvalBenchSummary): string {
  return `${bench.participantCount} ${bench.participantCount === 1 ? 'participant' : 'participants'}`;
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
  const archiveView = useArchiveView('evals');
  const archivedView = archiveView === 'archived';
  const benchesExpanded = useEvalsFilter((state) => state.benchesExpanded);
  const toggleBenchesExpanded = useEvalsFilter((state) => state.toggleBenchesExpanded);
  const benchesQuery = useQuery({
    ...evalBenchesQuery(orgId, { includeArchived: archivedView }),
    enabled: Boolean(orgId),
  });
  const query = useSectionSearchStore((state) => state.queries.evals);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const items = benchesQuery.data?.items ?? [];
  const activeItems = items.filter((bench) =>
    matchesArchiveView('list', (bench.archivedAt ?? null) !== null),
  );
  const archivedItems = items.filter((bench) =>
    matchesArchiveView('archived', (bench.archivedAt ?? null) !== null),
  );
  const listedItems = archivedView ? archivedItems : activeItems;
  const visible = listedItems.filter((bench) => matchesSectionSearch(query, bench.title));
  const toggleArchive = async (bench: EvalBenchSummary) => {
    const archived = (bench.archivedAt ?? null) !== null;
    try {
      const snapshot = await setEvalBenchArchived(orgId, bench.id, !archived);
      queryClient.setQueryData(evalBenchQueryKey(orgId, bench.id), snapshot);
      await queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: ['desk', 'threads'] });
    } catch (error) {
      toast.add({
        title: archived ? 'Could not restore eval' : 'Could not archive eval',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    }
  };
  const renderBench = (bench: EvalBenchSummary) => (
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
  );

  let content: ReactNode;
  if (benchesQuery.isError) {
    content = (
      <SidebarEmpty
        icon={FlaskConicalIcon}
        title="Failed to load experiments"
        testId="evals-error"
      />
    );
  } else if (benchesQuery.isPending) {
    content = <SidebarSkeleton rows={2} testId="evals-loading" />;
  } else if (listedItems.length === 0) {
    content = archivedView ? (
      <SidebarEmpty
        title="No archived experiments"
        hint="Archived experiments are kept here."
        icon={FlaskConicalIcon}
        testId="evals-archived-empty"
      />
    ) : (
      <SidebarEmpty
        title="No experiments yet"
        hint="Compare agents and external runners side by side."
        icon={FlaskConicalIcon}
        actionLabel="New experiment"
        onAction={() => orgId && void navigate(studioPath.evalNew(orgId))}
        testId="evals-empty"
      />
    );
  } else if (visible.length === 0) {
    content = (
      <SectionSearchEmpty onClear={() => setQuery('evals', '')} testId="evals-search-empty" />
    );
  } else {
    content = visible.map(renderBench);
  }

  return (
    <SidebarCategory testId="evals-section">
      <SectionSearch
        section="evals"
        value={query}
        onValueChange={(value) => setQuery('evals', value)}
        label="Search experiments"
        testId="evals-search"
      />
      {listedItems.length === 0 ? (
        content
      ) : (
        <SidebarGroup
          testId="evals-benches-section"
          expanded={benchesExpanded}
          onToggle={toggleBenchesExpanded}
          icon={<FlaskConicalIcon />}
          label="Experiments"
          count={listedItems.length}
          toggleTestId="evals-benches-toggle"
        >
          {content}
        </SidebarGroup>
      )}
      <EvalThreadsSection
        benches={items}
        activeThreadId={activeThreadId}
        onSelectDone={onSelectDone}
      />
    </SidebarCategory>
  );
}
