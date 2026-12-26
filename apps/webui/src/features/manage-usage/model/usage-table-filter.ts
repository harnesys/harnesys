import {
  type UsageGroupRow,
  type UsageMemberRow,
  usageKindLabel,
  usagePurposeDescription,
  usagePurposeLabel,
} from '@/entities/usage';
import type { UsageBreakdown } from './usage-filters';

function includesQuery(query: string, values: Array<string | null | undefined>): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  return values.some((value) => value?.toLowerCase().includes(needle) === true);
}

export function filterUsageGroupRows(
  breakdown: Exclude<UsageBreakdown, 'member' | 'issue' | 'runs'>,
  rows: UsageGroupRow[],
  query: string,
  agentNames: Record<string, string>,
): UsageGroupRow[] {
  if (query.trim().length === 0) {
    return rows;
  }
  return rows.filter((row) => {
    if (breakdown === 'agent') {
      const name = row.key === null ? null : (agentNames[row.key] ?? null);
      return includesQuery(query, [row.key, name]);
    }
    if (breakdown === 'model') {
      return includesQuery(query, [row.key]);
    }
    if (breakdown === 'purpose') {
      return includesQuery(query, [
        row.key,
        usagePurposeLabel(row.key),
        usagePurposeDescription(row.key),
      ]);
    }
    if (breakdown === 'kind') {
      return includesQuery(query, [row.key, usageKindLabel(row.key)]);
    }
    return includesQuery(query, [row.key, row.label]);
  });
}

export function filterUsageMemberRows(rows: UsageMemberRow[], query: string): UsageMemberRow[] {
  if (query.trim().length === 0) {
    return rows;
  }
  return rows.filter((row) =>
    includesQuery(query, [
      row.name,
      row.userId,
      row.name === null && row.userId === null ? 'Unattributed' : null,
    ]),
  );
}

export function usageSearchPlaceholder(breakdown: UsageBreakdown): string {
  switch (breakdown) {
    case 'agent':
      return 'Search agents...';
    case 'model':
      return 'Search models...';
    case 'purpose':
      return 'Search purposes...';
    case 'kind':
      return 'Search kinds...';
    case 'member':
      return 'Search members...';
    case 'thread':
      return 'Search threads...';
    case 'issue':
      return 'Search issues...';
    case 'workflow':
      return 'Search workflows...';
    case 'runs':
      return 'Search runs, models, purposes...';
  }
}
