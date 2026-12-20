import type { WorkflowStep, WorkflowStepStatus } from '@harnesys/contracts';
import { summarizeForeachStatuses } from '../../common/model/step-status';
import { formatRunDuration } from './run-format';

export interface RunForeachItem {
  index: number;
  pathKey: string;
  label: string;
  status: WorkflowStepStatus;
  failed: number;
  running: number;
  stepCount: number;
  durationMs: number | null;
  errorMessage?: string;
}

export type RunForeachStatusFilter = WorkflowStepStatus | 'all';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function primitiveText(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

/** Best-effort item label from the persisted step input. */
export function foreachItemLabel(step: WorkflowStep | undefined, index: number): string {
  if (step === undefined) {
    return `#${index}`;
  }
  const input = asRecord(step.input);
  if (input === null) {
    return `#${index}`;
  }
  const explicit = primitiveText(input.itemKey) ?? primitiveText(input.key);
  if (explicit !== undefined) {
    return `#${index} · ${explicit}`;
  }
  const item = primitiveText(input.item);
  if (item !== undefined) {
    return `#${index} · ${item}`;
  }
  return `#${index}`;
}

interface IndexedItemSteps {
  direct: WorkflowStep | null;
  descendants: WorkflowStep[];
}

function groupItemSteps(
  containerPath: string,
  steps: readonly WorkflowStep[],
): Map<number, IndexedItemSteps> {
  const pattern = new RegExp(`^${escapeRegExp(containerPath)}\\[(\\d+)\\](?:/(.*))?$`);
  const groups = new Map<number, IndexedItemSteps>();
  for (const step of steps) {
    const match = pattern.exec(step.pathKey);
    if (match === null) {
      continue;
    }
    const index = Number.parseInt(match[1] ?? '', 10);
    if (!Number.isInteger(index) || index < 0) {
      continue;
    }
    let group = groups.get(index);
    if (group === undefined) {
      group = { direct: null, descendants: [] };
      groups.set(index, group);
    }
    if (match[2] === undefined) {
      group.direct = step;
    } else {
      group.descendants.push(step);
    }
  }
  return groups;
}

function firstErrorMessage(steps: readonly WorkflowStep[]): string | undefined {
  for (const step of steps) {
    if (step.error !== null && step.error !== undefined) {
      return step.error.message;
    }
  }
  return undefined;
}

function sumDurations(steps: readonly WorkflowStep[]): number | null {
  let total = 0;
  let found = false;
  for (const step of steps) {
    if (step.startedAt === null) {
      continue;
    }
    const start = Date.parse(step.startedAt);
    const end = step.settledAt === null ? null : Date.parse(step.settledAt);
    if (Number.isNaN(start)) {
      continue;
    }
    const duration = end === null ? null : Math.max(0, end - start);
    if (duration !== null) {
      total += duration;
      found = true;
    }
  }
  return found ? total : null;
}

function itemFromGroup(
  index: number,
  containerPath: string,
  group: IndexedItemSteps,
  now: number,
): RunForeachItem {
  const allSteps = group.direct === null ? group.descendants : [group.direct, ...group.descendants];
  const statuses = allSteps.map((step) => step.status);
  const summary = summarizeForeachStatuses(statuses);
  const representative = group.direct ?? group.descendants[0];
  const duration = sumDurations(allSteps);
  const errorMessage = firstErrorMessage(allSteps);
  const item: RunForeachItem = {
    index,
    pathKey: `${containerPath}[${index}]`,
    label: foreachItemLabel(representative, index),
    status: group.direct?.status ?? (allSteps.length === 0 ? 'queued' : summary.status),
    failed: summary.counts.failed,
    running: summary.counts.running,
    stepCount: allSteps.length,
    durationMs:
      duration ??
      (representative?.startedAt != null
        ? Math.max(
            0,
            (representative.settledAt === null ? now : Date.parse(representative.settledAt)) -
              Date.parse(representative.startedAt),
          )
        : null),
  };
  if (errorMessage !== undefined) {
    item.errorMessage = errorMessage;
  }
  return item;
}

/** Builds the virtualizable list of foreach/loop items for a container path. */
export function foreachItemsForContainer(
  containerPath: string,
  steps: readonly WorkflowStep[],
  now: number = Date.now(),
): RunForeachItem[] {
  const groups = groupItemSteps(containerPath, steps);
  const items: RunForeachItem[] = [];
  for (const [index, group] of groups) {
    items.push(itemFromGroup(index, containerPath, group, now));
  }
  items.sort((left, right) => left.index - right.index);
  return items;
}

export function foreachItemsForPaths(
  containerPaths: readonly string[],
  steps: readonly WorkflowStep[],
  now: number = Date.now(),
): RunForeachItem[] {
  if (containerPaths.length <= 1) {
    return containerPaths[0] === undefined
      ? []
      : foreachItemsForContainer(containerPaths[0], steps, now);
  }
  const byIndex = new Map<number, RunForeachItem>();
  for (const path of containerPaths) {
    for (const item of foreachItemsForContainer(path, steps, now)) {
      const existing = byIndex.get(item.index);
      if (existing === undefined) {
        byIndex.set(item.index, item);
        continue;
      }
      const mergedStatuses: WorkflowStepStatus[] = [existing.status, item.status];
      byIndex.set(item.index, {
        ...existing,
        status: summarizeForeachStatuses(mergedStatuses).status,
        failed: existing.failed + item.failed,
        running: existing.running + item.running,
        stepCount: existing.stepCount + item.stepCount,
        durationMs:
          existing.durationMs === null && item.durationMs === null
            ? null
            : (existing.durationMs ?? 0) + (item.durationMs ?? 0),
        ...((existing.errorMessage ?? item.errorMessage)
          ? { errorMessage: existing.errorMessage ?? item.errorMessage }
          : {}),
      });
    }
  }
  return [...byIndex.values()].sort((left, right) => left.index - right.index);
}

export function itemStatusCounts(
  items: readonly RunForeachItem[],
): Record<WorkflowStepStatus, number> {
  const counts: Record<WorkflowStepStatus, number> = {
    queued: 0,
    running: 0,
    waiting: 0,
    waiting_capacity: 0,
    ok: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0,
    indeterminate: 0,
  };
  for (const item of items) {
    counts[item.status] += 1;
  }
  return counts;
}

export function filterForeachItems(
  items: readonly RunForeachItem[],
  query: string,
  status: RunForeachStatusFilter = 'all',
): RunForeachItem[] {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (status !== 'all' && item.status !== status) {
      return false;
    }
    if (needle.length === 0) {
      return true;
    }
    const haystack = [item.label, item.pathKey, item.status, item.errorMessage ?? '']
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function formatForeachItemDetail(item: RunForeachItem): string {
  const parts = [item.label, `${item.stepCount} step${item.stepCount === 1 ? '' : 's'}`];
  if (item.durationMs !== null) {
    parts.push(formatRunDuration(item.durationMs));
  }
  if (item.failed > 0) {
    parts.push(`${item.failed} failed`);
  }
  if (item.running > 0) {
    parts.push(`${item.running} running`);
  }
  return parts.join(' · ');
}
