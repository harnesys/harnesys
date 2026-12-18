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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';

function HeaderIconLink({
  label,
  to,
  testId,
  children,
}: {
  label: string;
  to: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to={to}
            aria-label={label}
            data-testid={testId}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function EvalsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-0.5">
      {orgId ? (
        <>
          <HeaderIconLink
            label="Presets"
            to={studioPath.evalPresets(orgId)}
            testId="evals-open-presets"
          >
            <ListChecksIcon className="size-3.5" />
          </HeaderIconLink>
          <HeaderIconLink
            label="Suites"
            to={studioPath.evalSuites(orgId)}
            testId="evals-open-suites"
          >
            <LayersIcon className="size-3.5" />
          </HeaderIconLink>
          <HeaderIconLink
            label="Scorecards"
            to={studioPath.evalScorecards(orgId)}
            testId="evals-open-scorecards"
          >
            <AwardIcon className="size-3.5" />
          </HeaderIconLink>
        </>
      ) : null}
      <MenuWithSearch
        orgId={orgId}
        onNew={() => orgId && void navigate(studioPath.evalNew(orgId))}
      />
    </div>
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
        {visible.map((bench) => (
          <SidebarCardRow
            key={bench.id}
            testId={`eval-bench-row-${bench.id}`}
            selected={location.pathname === studioPath.eval(orgId, bench.id)}
            leading={
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400">
                <FlaskConicalIcon className="size-4" />
              </span>
            }
            title={bench.title}
            meta={evalMeta(bench)}
            onClick={() => {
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
