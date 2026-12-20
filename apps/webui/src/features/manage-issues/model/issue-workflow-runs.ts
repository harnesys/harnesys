import type { IssueWorkflowRunPublic, IssuePublic } from '@harnesys/contracts';

export type ParsedWorkflowArgs =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string };

export function parseWorkflowArgs(text: string): ParsedWorkflowArgs {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: true, value: {} };
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: 'Arguments must be a JSON object.' };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'Arguments must be valid JSON.' };
  }
}

export interface IssueWorkflowSnapshotPreview {
  id: string;
  boardId: string;
  statusKey: string;
  title: string;
  labels: number;
  assignee: string | null;
  sourceId: string | null;
  branch: string | null;
}

export function issueWorkflowSnapshotPreview(issue: IssuePublic): IssueWorkflowSnapshotPreview {
  return {
    id: issue.id,
    boardId: issue.boardId,
    statusKey: issue.statusKey,
    title: issue.title,
    labels: issue.labels.length,
    assignee: issue.assignee?.displayName ?? null,
    sourceId: issue.sourceId,
    branch: issue.branch,
  };
}

export function workflowRunOutcomeLabel(run: IssueWorkflowRunPublic): string {
  if (run.status === 'running') {
    return 'running';
  }
  return run.outcome ?? run.status;
}

export function workflowRunResultText(result: unknown): string | null {
  if (result === null || result === undefined) {
    return null;
  }
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return String(result);
  }
}

export function workflowRunMeta(
  run: IssueWorkflowRunPublic,
  createdAtLabel: string,
): string[] {
  return [
    run.phase === 'effect' ? 'effect' : 'gate',
    run.workflowName ?? run.workflowId.slice(0, 8),
    run.workflowVersion == null ? null : `v${run.workflowVersion}`,
    createdAtLabel,
  ].filter((part): part is string => part !== null);
}
