import { SearchIcon, XIcon } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import type {
  UsageGroupRow,
  UsageIssuesReport,
  UsageMemberRow,
  UsageReport,
  UsageRunsReport,
} from '@/entities/usage';
import { Input } from '@/shared/ui/input';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import {
  emptyServerText,
  usageBreakdownDescription,
  usageBreakdownTotalRows,
} from '../model/usage-breakdown-copy';
import type { UsageBreakdown as UsageBreakdownKind } from '../model/usage-filters';
import { USAGE_BREAKDOWN_OPTIONS } from '../model/usage-filters';
import { usagePageCount } from '../model/usage-pagination';
import {
  filterUsageGroupRows,
  filterUsageMemberRows,
  usageSearchPlaceholder,
} from '../model/usage-table-filter';
import type { AgentBudgetInfo } from '../model/use-usage';
import { UsageIssuesTable } from './usage-issues-table';
import { UsageMemberTable } from './usage-member-table';
import { UsagePagination } from './usage-pagination';
import { UsageRunsTable } from './usage-runs-table';
import { UsageTable } from './usage-table';

type ClientBreakdown = Exclude<UsageBreakdownKind, 'member' | 'issue' | 'runs'>;

function isClientBreakdown(breakdown: UsageBreakdownKind): breakdown is ClientBreakdown {
  return breakdown !== 'member' && breakdown !== 'issue' && breakdown !== 'runs';
}

export interface UsageBreakdownProps {
  orgId: string;
  breakdown: UsageBreakdownKind;
  setBreakdown: (breakdown: UsageBreakdownKind) => void;
  report: UsageReport;
  rows: UsageGroupRow[];
  agentBudgets: Record<string, AgentBudgetInfo>;
  todaySpend: Record<string, number>;
  agentNames: Record<string, string>;
  issues: UsageIssuesReport | undefined;
  issuesLoading: boolean;
  runs: UsageRunsReport | undefined;
  runsLoading: boolean;
  breakdownLoading: boolean;
  page: number;
  pageSize: number;
  search: string;
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  onSearch: (search: string) => void;
}

export function UsageBreakdown({
  orgId,
  breakdown,
  setBreakdown,
  report,
  rows,
  agentBudgets,
  todaySpend,
  agentNames,
  issues,
  issuesLoading,
  runs,
  runsLoading,
  breakdownLoading,
  page,
  pageSize,
  search,
  onPage,
  onPageSize,
  onSearch,
}: UsageBreakdownProps) {
  const clientRows = isClientBreakdown(breakdown)
    ? filterUsageGroupRows(breakdown, rows, search, agentNames)
    : [];
  const filteredMembers =
    breakdown === 'member' ? filterUsageMemberRows(report.byMember, search) : [];
  const clientTotal = breakdown === 'member' ? filteredMembers.length : clientRows.length;
  const total = usageBreakdownTotalRows(breakdown, clientTotal, issues, runs);
  const pageCount = usagePageCount(total, pageSize);
  const loading = loadingOf(breakdown, {
    runs: runsLoading,
    issues: issuesLoading,
    breakdown: breakdownLoading,
  });
  useEffect(() => {
    if (!loading && total > 0 && page > pageCount) {
      onPage(pageCount);
    }
  }, [loading, total, page, pageCount, onPage]);
  const currentPage = Math.min(Math.max(page, 1), pageCount);
  const pageOffset = (currentPage - 1) * pageSize;
  const visibleRows = clientRows.slice(pageOffset, pageOffset + pageSize);
  const visibleMembers = filteredMembers.slice(pageOffset, pageOffset + pageSize);
  const showPagination = total > 0;

  return (
    <SettingsSection
      label="Breakdown"
      description={usageBreakdownDescription(breakdown)}
      actions={
        <div className="max-w-full overflow-x-auto">
          <ToggleGroup
            variant="segment"
            value={[breakdown]}
            onValueChange={(next) => {
              const picked = next[0];
              const found = USAGE_BREAKDOWN_OPTIONS.find((option) => option.value === picked);
              if (found !== undefined) {
                setBreakdown(found.value);
              }
            }}
            data-testid="usage-breakdown-toggle"
          >
            {USAGE_BREAKDOWN_OPTIONS.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <SearchField
          value={search}
          placeholder={usageSearchPlaceholder(breakdown)}
          onChange={onSearch}
        />
        {breakdownContent({
          orgId,
          breakdown,
          report,
          rows,
          visibleRows,
          visibleMembers,
          clientTotal,
          agentBudgets,
          todaySpend,
          agentNames,
          issues,
          issuesLoading,
          runs,
          runsLoading,
          breakdownLoading,
          search,
        })}
        {showPagination ? (
          <UsagePagination
            offset={pageOffset}
            total={total}
            pageSize={pageSize}
            onOffset={(offset) => onPage(Math.floor(offset / pageSize) + 1)}
            onPageSize={onPageSize}
          />
        ) : null}
      </div>
    </SettingsSection>
  );
}

function SearchField({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative w-full max-w-sm">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label={placeholder}
        placeholder={placeholder}
        className="pr-8 pl-8"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        data-testid="usage-search"
      />
      {value.length > 0 ? (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => {
            onChange('');
          }}
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat switch-like render over each breakdown table
function breakdownContent(input: {
  orgId: string;
  breakdown: UsageBreakdownKind;
  report: UsageReport;
  rows: UsageGroupRow[];
  visibleRows: UsageGroupRow[];
  visibleMembers: UsageMemberRow[];
  clientTotal: number;
  agentBudgets: Record<string, AgentBudgetInfo>;
  todaySpend: Record<string, number>;
  agentNames: Record<string, string>;
  issues: UsageIssuesReport | undefined;
  issuesLoading: boolean;
  runs: UsageRunsReport | undefined;
  runsLoading: boolean;
  breakdownLoading: boolean;
  search: string;
}): ReactNode {
  if (input.breakdown === 'member') {
    if (input.report.byMember.length === 0) {
      return <EmptyRow text="No member attribution in this range." />;
    }
    if (input.clientTotal === 0) {
      return <EmptyRow text="No members match this search." />;
    }
    return <UsageMemberTable byMember={input.visibleMembers} totalsFrom={input.report.byMember} />;
  }
  if (input.breakdown === 'runs') {
    if (input.runsLoading) {
      return <EmptyRow text="Loading runs..." />;
    }
    if (input.runs === undefined) {
      return <EmptyRow text="No run-linked usage in this range." />;
    }
    if (input.runs.rows.length === 0) {
      return (
        <EmptyRow
          text={emptyServerText(
            input.runs.rowsTotal,
            input.search,
            'No runs match this search.',
            'No run-linked usage in this range.',
          )}
        />
      );
    }
    return <UsageRunsTable orgId={input.orgId} report={input.runs} agentNames={input.agentNames} />;
  }
  if (input.breakdown === 'issue') {
    if (input.issuesLoading) {
      return <EmptyRow text="Loading issues..." />;
    }
    if (input.issues === undefined) {
      return <EmptyRow text="No issue-linked usage in this range." />;
    }
    if (input.issues.rows.length === 0) {
      return (
        <EmptyRow
          text={emptyServerText(
            input.issues.rowsTotal,
            input.search,
            'No issues match this search.',
            'No issue-linked usage in this range.',
          )}
        />
      );
    }
    return (
      <UsageIssuesTable orgId={input.orgId} report={input.issues} agentNames={input.agentNames} />
    );
  }
  if (input.breakdownLoading) {
    return <EmptyRow text="Loading breakdown..." />;
  }
  if (input.rows.length === 0) {
    return <EmptyRow text="No usage in this range." />;
  }
  if (input.visibleRows.length === 0) {
    return <EmptyRow text="No rows match this search." />;
  }
  return (
    <>
      <UsageTable
        orgId={input.orgId}
        breakdown={input.breakdown}
        rows={input.visibleRows}
        totals={input.report.totals}
        agentBudgets={input.agentBudgets}
        todaySpend={input.todaySpend}
        agentNames={input.agentNames}
      />
      {input.breakdown === 'thread' ? (
        <p className="border-t px-3 py-2 text-muted-foreground text-xs">
          Thread attribution is stored when a call is recorded, so spend from deleted threads stays
          in totals.
        </p>
      ) : null}
      {input.breakdown === 'workflow' ? (
        <p className="border-t px-3 py-2 text-muted-foreground text-xs">
          Includes workflow llm/decision calls and agent steps run by workflows; unattributed usage
          stays in totals. Open a workflow or use the Runs table below to see each model, purpose
          and call cost.
        </p>
      ) : null}
      {input.breakdown === 'purpose' || input.breakdown === 'kind' ? (
        <p className="border-t px-3 py-2 text-muted-foreground text-xs">
          Covers every recorded model call: run chat, compaction, workflows, memory crawler passes,
          memory and knowledge embeddings, content guards, probes, media and eval judges. Background
          calls without a run are included here and in totals, but not in the Runs table below.
        </p>
      ) : null}
    </>
  );
}

function loadingOf(
  breakdown: UsageBreakdownKind,
  loading: { runs: boolean; issues: boolean; breakdown: boolean },
): boolean {
  if (breakdown === 'runs') {
    return loading.runs;
  }
  if (breakdown === 'issue') {
    return loading.issues;
  }
  return loading.breakdown;
}

function EmptyRow({ text }: { text: string }) {
  return (
    <div className="flex h-32 items-center justify-center rounded-lg border text-muted-foreground text-sm">
      {text}
    </div>
  );
}
