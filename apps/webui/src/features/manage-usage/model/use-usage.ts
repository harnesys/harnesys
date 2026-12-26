import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { topLevelAgents } from '@/entities/agent';
import { getUsage, getUsageIssues, getUsageRuns } from '@/entities/usage';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { fetchOrgAgents } from '@/shared/api/agents';
import { dayKeyInTimeZone, startOfDayInTimeZone } from '@/shared/lib/time-zone';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import {
  coarsestGroupForDays,
  daysInRange,
  groupAllowedForDays,
  type UsageBreakdown,
  type UsageRangePreset,
  type UsageTimeGroup,
  usageRangeFromDays,
  usageRangeFromPreset,
} from './usage-filters';
import { USAGE_PAGE_SIZE_DEFAULT, USAGE_SEARCH_DEBOUNCE_MS } from './usage-pagination';

export interface AgentBudgetInfo {
  name: string;
  budgetUsdDaily: number | null;
}

export function useUsageBoard(orgId: string) {
  const queryClient = useQueryClient();
  const timeZone = useOrgTimeZone();
  const [timeGroup, setTimeGroup] = useState<UsageTimeGroup>('day');
  const [breakdown, setBreakdownState] = useState<UsageBreakdown>('agent');
  const [preset, setPresetState] = useState<UsageRangePreset | 'custom'>(30);
  const [customFrom, setCustomFrom] = useState(() => {
    const today = new Date();
    return dayKeyInTimeZone(timeZone, new Date(today.getTime() - 29 * 86_400_000));
  });
  const [customTo, setCustomTo] = useState(() => dayKeyInTimeZone(timeZone, new Date()));
  const [agents, setAgents] = useState<string[]>([]);
  const [rangeAnchor, setRangeAnchor] = useState(() => new Date());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState<number>(USAGE_PAGE_SIZE_DEFAULT);
  const [search, setSearchState] = useState('');
  const debouncedSearch = useDebouncedValue(search, USAGE_SEARCH_DEBOUNCE_MS);
  const serverSearch = search.trim().length === 0 ? '' : debouncedSearch.trim();
  const runsSearch = breakdown === 'runs' ? serverSearch : '';
  const issuesSearch = breakdown === 'issue' ? serverSearch : '';
  const offset = (page - 1) * pageSize;
  const setBreakdown = (next: UsageBreakdown) => {
    setBreakdownState(next);
    setSearchState('');
    setPage(1);
  };
  const setSearch = (next: string) => {
    setSearchState(next);
    setPage(1);
  };
  const setPageSize = (next: number) => {
    setPageSizeState(next);
    setPage(1);
  };
  const customRange =
    preset === 'custom' ? usageRangeFromDays(timeZone, customFrom, customTo) : null;
  const range =
    preset === 'custom'
      ? (customRange ?? usageRangeFromPreset(30, timeZone, rangeAnchor))
      : usageRangeFromPreset(preset, timeZone, rangeAnchor);
  const rangeDays = preset === 'custom' ? daysInRange(customFrom, customTo) : preset;
  const reportQuery = useQuery({
    queryKey: ['usage', orgId, 'report', { timeGroup, agents, range, timeZone }],
    queryFn: () => getUsage(orgId, { groupBy: timeGroup, agents, ...range }),
    enabled: Boolean(orgId),
  });
  const breakdownQuery = useQuery({
    queryKey: ['usage', orgId, 'breakdown', { breakdown, agents, range, timeZone }],
    queryFn: () =>
      getUsage(orgId, {
        groupBy: breakdownGroupOf(breakdown),
        agents,
        ...range,
      }),
    enabled:
      Boolean(orgId) && breakdown !== 'member' && breakdown !== 'issue' && breakdown !== 'runs',
  });
  const agentsQuery = useQuery({
    queryKey: ['usage', orgId, 'agents'],
    queryFn: () => fetchOrgAgents(orgId),
    enabled: Boolean(orgId),
  });
  const todayQuery = useQuery({
    queryKey: ['usage', orgId, 'budget-day', timeZone],
    queryFn: () => {
      const now = new Date();
      return getUsage(orgId, {
        groupBy: 'agent',
        from: startOfDayInTimeZone(timeZone, now),
        to: now.toISOString(),
      });
    },
    enabled: Boolean(orgId),
  });
  const runsQuery = useQuery({
    queryKey: [
      'usage',
      orgId,
      'runs',
      { agents, range, timeZone, limit: pageSize, offset, search: runsSearch },
    ],
    queryFn: () =>
      getUsageRuns(orgId, {
        agents,
        ...range,
        limit: pageSize,
        offset,
        ...(runsSearch.length > 0 ? { q: runsSearch } : {}),
      }),
    enabled: Boolean(orgId),
  });
  const issuesQuery = useQuery({
    queryKey: [
      'usage',
      orgId,
      'issues',
      { agents, range, timeZone, limit: pageSize, offset, search: issuesSearch },
    ],
    queryFn: () =>
      getUsageIssues(orgId, {
        agents,
        ...range,
        limit: pageSize,
        offset,
        ...(issuesSearch.length > 0 ? { q: issuesSearch } : {}),
      }),
    enabled: Boolean(orgId),
  });
  const setPreset = (next: UsageRangePreset | 'custom') => {
    const nextDays = next === 'custom' ? daysInRange(customFrom, customTo) : next;
    if (!groupAllowedForDays(timeGroup, nextDays)) {
      setTimeGroup(coarsestGroupForDays(nextDays));
    }
    setRangeAnchor(new Date());
    setPresetState(next);
    setPage(1);
  };
  const setCustomRange = (from: string, to: string) => {
    setCustomFrom(from);
    setCustomTo(to);
    const days = daysInRange(from, to);
    if (!groupAllowedForDays(timeGroup, days)) {
      setTimeGroup(coarsestGroupForDays(days));
    }
    setPresetState('custom');
    setPage(1);
  };
  const toggleAgent = (agentId: string) => {
    setAgents((current) =>
      current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId],
    );
    setPage(1);
  };
  const clearAgents = () => {
    setAgents([]);
    setPage(1);
  };
  const allItems = agentsQuery.data?.items ?? [];
  const items = topLevelAgents(allItems);
  return {
    timeZone,
    timeGroup,
    setTimeGroup,
    breakdown,
    setBreakdown,
    page,
    pageSize,
    search,
    setPage,
    setPageSize,
    setSearch,
    preset,
    setPreset,
    customFrom,
    customTo,
    setCustomRange,
    rangeDays,
    range,
    agents,
    toggleAgent,
    clearAgents,
    agentOptions: items.map((item) => item.id),
    agentBudgets: agentBudgetsOf(allItems),
    agentNames: agentNamesOf(allItems),
    todaySpend: todaySpendOf(todayQuery.data?.rows ?? []),
    runs: runsQuery.data,
    runsLoading: runsQuery.isLoading,
    issues: issuesQuery.data,
    report: reportQuery.data,
    breakdownRows: breakdownQuery.data?.rows ?? [],
    breakdownLoading: breakdownQuery.isLoading,
    issuesLoading: issuesQuery.isLoading,
    isLoading: reportQuery.isLoading,
    isError: reportQuery.isError,
    error: reportQuery.error,
    refresh: () => {
      setRangeAnchor(new Date());
      void queryClient.invalidateQueries({ queryKey: ['usage', orgId] });
    },
  };
}

function breakdownGroupOf(
  breakdown: UsageBreakdown,
): 'agent' | 'model' | 'purpose' | 'kind' | 'thread' | 'workflow' {
  if (breakdown === 'model') {
    return 'model';
  }
  if (breakdown === 'purpose') {
    return 'purpose';
  }
  if (breakdown === 'kind') {
    return 'kind';
  }
  if (breakdown === 'thread') {
    return 'thread';
  }
  if (breakdown === 'workflow') {
    return 'workflow';
  }
  return 'agent';
}

function agentBudgetsOf(
  items: { id: string; name: string; budgetUsdDaily: number | null }[],
): Record<string, AgentBudgetInfo> {
  const result: Record<string, AgentBudgetInfo> = {};
  for (const item of items) {
    result[item.id] = { name: item.name, budgetUsdDaily: item.budgetUsdDaily };
  }
  return result;
}

function agentNamesOf(items: { id: string; name: string }[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of items) {
    result[item.id] = item.name;
  }
  return result;
}

function todaySpendOf(rows: { key: string | null; costUsd: number }[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const row of rows) {
    if (row.key !== null) {
      result[row.key] = row.costUsd;
    }
  }
  return result;
}
