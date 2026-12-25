import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { topLevelAgents } from '@/entities/agent';
import { getUsage, getUsageIssues, getUsageRuns } from '@/entities/usage';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { fetchOrgAgents } from '@/shared/api/agents';
import { dayKeyInTimeZone, startOfDayInTimeZone } from '@/shared/lib/time-zone';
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

const RUNS_LIMIT = 50;

export interface AgentBudgetInfo {
  name: string;
  budgetUsdDaily: number | null;
}

export function useUsageBoard(orgId: string) {
  const queryClient = useQueryClient();
  const timeZone = useOrgTimeZone();
  const [timeGroup, setTimeGroup] = useState<UsageTimeGroup>('day');
  const [breakdown, setBreakdown] = useState<UsageBreakdown>('agent');
  const [preset, setPresetState] = useState<UsageRangePreset | 'custom'>(30);
  const [customFrom, setCustomFrom] = useState(() => {
    const today = new Date();
    return dayKeyInTimeZone(timeZone, new Date(today.getTime() - 29 * 86_400_000));
  });
  const [customTo, setCustomTo] = useState(() => dayKeyInTimeZone(timeZone, new Date()));
  const [agents, setAgents] = useState<string[]>([]);
  const [rangeAnchor, setRangeAnchor] = useState(() => new Date());
  const [runsLimit, setRunsLimit] = useState(RUNS_LIMIT);
  const [issuesLimit, setIssuesLimit] = useState(RUNS_LIMIT);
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
      Boolean(orgId) &&
      (breakdown === 'agent' ||
        breakdown === 'model' ||
        breakdown === 'thread' ||
        breakdown === 'workflow'),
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
    queryKey: ['usage', orgId, 'runs', { agents, range, timeZone, runsLimit }],
    queryFn: () => getUsageRuns(orgId, { agents, ...range, limit: runsLimit }),
    enabled: Boolean(orgId),
  });
  const issuesQuery = useQuery({
    queryKey: ['usage', orgId, 'issues', { agents, range, timeZone, issuesLimit }],
    queryFn: () => getUsageIssues(orgId, { agents, ...range, limit: issuesLimit }),
    enabled: Boolean(orgId),
  });
  const setPreset = (next: UsageRangePreset | 'custom') => {
    const nextDays = next === 'custom' ? daysInRange(customFrom, customTo) : next;
    if (!groupAllowedForDays(timeGroup, nextDays)) {
      setTimeGroup(coarsestGroupForDays(nextDays));
    }
    setRangeAnchor(new Date());
    setPresetState(next);
  };
  const setCustomRange = (from: string, to: string) => {
    setCustomFrom(from);
    setCustomTo(to);
    const days = daysInRange(from, to);
    if (!groupAllowedForDays(timeGroup, days)) {
      setTimeGroup(coarsestGroupForDays(days));
    }
    setPresetState('custom');
  };
  const toggleAgent = (agentId: string) => {
    setAgents((current) =>
      current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId],
    );
  };
  const allItems = agentsQuery.data?.items ?? [];
  const items = topLevelAgents(allItems);
  return {
    timeZone,
    timeGroup,
    setTimeGroup,
    breakdown,
    setBreakdown,
    preset,
    setPreset,
    customFrom,
    customTo,
    setCustomRange,
    rangeDays,
    range,
    agents,
    toggleAgent,
    clearAgents: () => setAgents([]),
    agentOptions: items.map((item) => item.id),
    agentBudgets: agentBudgetsOf(allItems),
    agentNames: agentNamesOf(allItems),
    todaySpend: todaySpendOf(todayQuery.data?.rows ?? []),
    runs: runsQuery.data,
    issues: issuesQuery.data,
    canLoadMoreRuns: (runsQuery.data?.rowsTotal ?? 0) > runsLimit,
    canLoadMoreIssues: (issuesQuery.data?.rowsTotal ?? 0) > issuesLimit,
    loadMoreRuns: () => setRunsLimit((limit) => Math.min(limit + RUNS_LIMIT, 200)),
    loadMoreIssues: () => setIssuesLimit((limit) => Math.min(limit + RUNS_LIMIT, 200)),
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

function breakdownGroupOf(breakdown: UsageBreakdown): 'agent' | 'model' | 'thread' | 'workflow' {
  if (breakdown === 'model') {
    return 'model';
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
