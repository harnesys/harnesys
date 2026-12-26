import type { UsageIssuesReport, UsageRunsReport } from '@/entities/usage';
import type { UsageBreakdown } from './usage-filters';

export function usageBreakdownDescription(breakdown: UsageBreakdown): string {
  if (breakdown === 'agent') {
    return 'Cost and tokens per agent. Budget shows the daily limit and today’s share.';
  }
  if (breakdown === 'model') {
    return 'Cost and tokens per model stored on the usage row.';
  }
  if (breakdown === 'purpose') {
    return 'Where model spend goes: chat, workflows, memory passes, embeddings, guards, media and other system calls.';
  }
  if (breakdown === 'kind') {
    return 'Cost and tokens by model kind: chat, decision, embedding, speech, transcription and image.';
  }
  if (breakdown === 'member') {
    return 'Cost and tokens per the person who started each run. Unattributed means the run row is gone.';
  }
  if (breakdown === 'thread') {
    return 'Cost and tokens per thread. Open a thread to inspect its runs.';
  }
  if (breakdown === 'workflow') {
    return 'Cost and tokens per workflow, including llm/decision steps and agent steps run inside workflows. Open a workflow or a run to inspect what spent the money.';
  }
  if (breakdown === 'runs') {
    return 'Most recent run/model rows in the selected range, newest first. Run-less background calls (embeddings, probes, some memory passes) are in totals and Purposes.';
  }
  return 'Cost and tokens per board issue, most expensive first.';
}

export function usageBreakdownTotalRows(
  breakdown: UsageBreakdown,
  clientTotal: number,
  issues: UsageIssuesReport | undefined,
  runs: UsageRunsReport | undefined,
): number {
  if (breakdown === 'runs') {
    return runs?.rowsTotal ?? 0;
  }
  if (breakdown === 'issue') {
    return issues?.rowsTotal ?? 0;
  }
  return clientTotal;
}

export function emptyServerText(
  rowsTotal: number,
  search: string,
  searchEmpty: string,
  rangeEmpty: string,
): string {
  if (rowsTotal > 0) {
    return 'No rows on this page.';
  }
  return search.trim().length > 0 ? searchEmpty : rangeEmpty;
}
