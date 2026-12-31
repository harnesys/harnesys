import type {
  WorkflowDefinition,
  WorkflowRun,
  WorkflowRunOrigin,
  WorkflowRunStatus,
} from '@harnesys/contracts';

export interface WorkflowRunFilter {
  query?: string;
  status?: WorkflowRunStatus | 'all';
  origin?: WorkflowRunOrigin | 'all';
  workflowId?: string;
}

export function workflowTags(definitions: readonly WorkflowDefinition[]): string[] {
  const tags = new Set<string>();
  for (const definition of definitions) {
    for (const tag of definition.tags) {
      tags.add(tag);
    }
  }
  return [...tags].sort((left, right) => left.localeCompare(right));
}

export function filterWorkflowDefinitions(
  definitions: readonly WorkflowDefinition[],
  query: string,
  tag?: string | null,
  options: { includeArchived?: boolean } = {},
): WorkflowDefinition[] {
  const needle = query.trim().toLowerCase();
  return definitions.filter((definition) => {
    if (!options.includeArchived && definition.status === 'archived') {
      return false;
    }
    if (tag !== undefined && tag !== null && tag.length > 0 && !definition.tags.includes(tag)) {
      return false;
    }
    if (needle.length === 0) {
      return true;
    }
    const haystack = [definition.name, definition.slug, definition.description, ...definition.tags]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function isWorkflowArchived(
  definition: Pick<WorkflowDefinition, 'status' | 'archivedAt'>,
): boolean {
  return definition.status === 'archived' || (definition.archivedAt ?? null) !== null;
}

export function workflowVersionLabel(definition: WorkflowDefinition): string {
  const active = definition.activeVersion?.versionNumber;
  const draft = definition.draft?.versionNumber;
  if (active !== undefined) {
    return draft !== undefined && draft !== active ? `v${active} · draft v${draft}` : `v${active}`;
  }
  if (draft !== undefined) {
    return `draft v${draft}`;
  }
  if (definition.activeVersionId !== null && active === undefined) {
    if (draft === undefined && definition.latestVersionNumber != null) {
      return `v${definition.latestVersionNumber}`;
    }
  }
  if (definition.latestVersionNumber != null) {
    return `draft v${definition.latestVersionNumber}`;
  }
  return 'unpublished';
}

export function workflowDefinitionMeta(
  definition: WorkflowDefinition,
  liveRunCount?: number,
): string {
  const runs = liveRunCount ?? definition.runCount ?? 0;
  const runText = `${runs} ${runs === 1 ? 'run' : 'runs'}`;
  return `${workflowVersionLabel(definition)} · ${runText}`;
}

export function workflowDefinitionMatchesQuery(
  definition: WorkflowDefinition,
  query: string,
): boolean {
  return filterWorkflowDefinitions([definition], query).length > 0;
}

const ACTIVE_RUN_PRIORITY: Readonly<Partial<Record<WorkflowRunStatus, number>>> = {
  running: 5,
  waiting: 4,
  waiting_capacity: 3,
  paused: 2,
  queued: 1,
};

/** Newest active run wins ties; `running` outranks waiting, paused and queued runs. */
export function pickActiveWorkflowRun(
  runs: readonly WorkflowRun[] | undefined,
): WorkflowRun | null {
  if (runs === undefined) {
    return null;
  }
  let best: WorkflowRun | null = null;
  let bestPriority = 0;
  for (const run of runs) {
    const priority = ACTIVE_RUN_PRIORITY[run.status] ?? 0;
    if (priority > bestPriority) {
      best = run;
      bestPriority = priority;
    }
  }
  return best;
}

export function workflowRunMatchesQuery(run: WorkflowRun, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  const haystack = [
    run.id,
    run.definitionId,
    run.definitionName ?? '',
    run.status,
    run.origin,
    run.verdict ?? '',
    run.error?.message ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

export function filterWorkflowRuns(
  runs: readonly WorkflowRun[],
  filter: WorkflowRunFilter = {},
): WorkflowRun[] {
  return runs.filter((run) => {
    if (filter.workflowId !== undefined && run.definitionId !== filter.workflowId) {
      return false;
    }
    if (filter.status !== undefined && filter.status !== 'all' && run.status !== filter.status) {
      return false;
    }
    if (filter.origin !== undefined && filter.origin !== 'all' && run.origin !== filter.origin) {
      return false;
    }
    return workflowRunMatchesQuery(run, filter.query ?? '');
  });
}

const ORIGIN_LABELS: Record<WorkflowRunOrigin, string> = {
  ui: 'UI',
  thread: 'Thread',
  issue: 'Issue',
  board_rule: 'Board rule',
  schedule: 'Schedule',
  webhook: 'Webhook',
  event: 'Event',
  api: 'API',
  subflow: 'Subflow',
};

export function workflowRunOriginLabel(origin: WorkflowRunOrigin): string {
  return ORIGIN_LABELS[origin];
}

export function workflowRunLabel(run: WorkflowRun): string {
  return run.definitionName?.trim() || `Workflow ${run.definitionId.slice(0, 8)}`;
}

export function workflowRunMeta(run: WorkflowRun): string {
  const parts = [workflowRunOriginLabel(run.origin), `v${run.versionNumber ?? '?'}`];
  if (run.usage.steps > 0) {
    parts.push(`${run.usage.steps} ${run.usage.steps === 1 ? 'step' : 'steps'}`);
  }
  return parts.join(' · ');
}
