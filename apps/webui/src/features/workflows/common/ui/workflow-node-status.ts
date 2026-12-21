import type { WorkflowNodeIssue } from '../model/graph-types';

export function issueCounts(issues: readonly WorkflowNodeIssue[] | undefined): {
  errors: number;
  warnings: number;
} {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues ?? []) {
    if (issue.severity === 'error') {
      errors += 1;
    } else {
      warnings += 1;
    }
  }
  return { errors, warnings };
}

export function nodeTitle(
  issues: readonly WorkflowNodeIssue[] | undefined,
  extra: string | undefined,
): string | undefined {
  const lines: string[] = [];
  for (const issue of issues ?? []) {
    lines.push(issue.message);
  }
  if (extra !== undefined && extra.length > 0) {
    lines.push(extra);
  }
  return lines.length === 0 ? undefined : lines.join('\n');
}

export function nodeBorderClass(
  errors: number,
  warnings: number,
  status: string | undefined,
): string {
  if (errors > 0 || status === 'failed' || status === 'indeterminate') {
    return 'border-destructive/70';
  }
  if (warnings > 0 || status === 'waiting' || status === 'waiting_capacity') {
    return 'border-amber-500/60';
  }
  if (status === 'running') {
    return 'border-live';
  }
  if (status === 'ok') {
    return 'border-status-ok/50';
  }
  return 'border-border';
}

export function nodeStatusRingClass(
  running: boolean,
  waiting: boolean,
  failed: boolean,
  active: boolean,
  status: string | undefined,
): string {
  if (running) {
    return 'border-live ring-2 ring-live/40 shadow-md shadow-live/10';
  }
  if (waiting) {
    return 'border-amber-500/80 ring-2 ring-amber-500/30';
  }
  if (failed) {
    return 'border-destructive/80 ring-2 ring-destructive/30';
  }
  if (active && status === 'ok') {
    return 'border-status-ok/70 ring-2 ring-status-ok/25';
  }
  if (active) {
    return 'border-sidebar-ring/70 ring-2 ring-sidebar-ring/30';
  }
  return '';
}

export function statusToneTextClass(tone: string): string {
  if (tone === 'live') {
    return 'text-live';
  }
  if (tone === 'wait' || tone === 'warn') {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (tone === 'danger') {
    return 'text-destructive';
  }
  if (tone === 'ok') {
    return 'text-status-ok';
  }
  if (tone === 'info') {
    return 'text-status-info';
  }
  return 'text-muted-foreground';
}

export function statusToneRowClass(tone: string): string {
  if (tone === 'live') {
    return 'bg-live/10';
  }
  if (tone === 'wait' || tone === 'warn') {
    return 'bg-amber-500/10';
  }
  if (tone === 'danger') {
    return 'bg-destructive/5';
  }
  if (tone === 'ok') {
    return 'bg-status-ok/5';
  }
  return '';
}
