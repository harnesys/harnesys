import type { EvalBenchSummary } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import {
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
import { evalBenchesQuery } from '@/shared/api/eval-bench';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot } from '@/shared/ui/status-dot';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';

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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function evalMeta(bench: EvalBenchSummary): string {
  const panes = `${bench.participantCount} ${bench.participantCount === 1 ? 'participant' : 'participants'}`;
  return `${benchStatusLabel(bench.status)} · ${panes}`;
}

export function EvalsSection({ onSelectDone }: { onSelectDone: () => void }) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const location = useLocation();
  const benchesQuery = useQuery({ ...evalBenchesQuery(orgId), enabled: Boolean(orgId) });
  const query = useSectionSearchStore((state) => state.queries.evals);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const items = benchesQuery.data?.items ?? [];
  const visible = items.filter((bench) => matchesSectionSearch(query, bench.title));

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
        {visible.length === 0 ? (
          <SectionSearchEmpty onClear={() => setQuery('evals', '')} testId="evals-search-empty" />
        ) : null}
        {visible.map((bench) => {
          const running = bench.status === 'running';
          return (
            <SidebarCardRow
              key={bench.id}
              testId={`eval-bench-row-${bench.id}`}
              selected={location.pathname === studioPath.eval(orgId, bench.id)}
              dataAttributes={{ 'data-active-eval': running ? 'true' : 'false' }}
              leading={
                <span className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400">
                  <FlaskConicalIcon className="size-4" />
                  {running ? (
                    <span
                      className="absolute -top-0.5 -left-0.5 flex"
                      data-testid={`eval-bench-active-${bench.id}`}
                    >
                      <StatusDot
                        tone="live"
                        label="Eval running"
                        className="size-2 ring-2 ring-sidebar"
                      />
                    </span>
                  ) : null}
                </span>
              }
              title={bench.title}
              meta={<span className={running ? 'text-live' : undefined}>{evalMeta(bench)}</span>}
              onClick={() => {
                if (!orgId) {
                  return;
                }
                void navigate(studioPath.eval(orgId, bench.id));
                onSelectDone();
              }}
            />
          );
        })}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-0.5 pb-1">
      <SectionSearch
        section="evals"
        value={query}
        onValueChange={(value) => setQuery('evals', value)}
        label="Search evals"
        testId="evals-search"
      />
      {content}
    </div>
  );
}
