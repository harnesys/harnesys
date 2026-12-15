import type { WorkspaceRef } from '@harnesys/contracts';
import { type SelectOption, THREAD_DIR_VALUE } from './thread-binding';

export const WORKSPACE_INHERIT_VALUE = '__inherit__';
export const WORKSPACE_SOURCE_PREFIX = 'source:';
export const WORKSPACE_FOLDER_PREFIX = 'folder:';
export const WORKSPACE_BROWSE_VALUE = '__browse__';

export interface WorkspaceSourceOption {
  id: string;
  name: string;
}

export function workspaceValueOf(ref: WorkspaceRef | null): string {
  if (ref === null || ref.kind === 'inherit') {
    return WORKSPACE_INHERIT_VALUE;
  }
  if (ref.kind === 'thread') {
    return THREAD_DIR_VALUE;
  }
  if (ref.kind === 'folder') {
    return WORKSPACE_BROWSE_VALUE;
  }
  return `${WORKSPACE_SOURCE_PREFIX}${ref.sourceId}`;
}

export function workspaceRefFrom(value: string): WorkspaceRef {
  if (value === WORKSPACE_INHERIT_VALUE) {
    return { kind: 'inherit' };
  }
  if (value === THREAD_DIR_VALUE) {
    return { kind: 'thread' };
  }
  if (value.startsWith(WORKSPACE_SOURCE_PREFIX)) {
    return { kind: 'source', sourceId: value.slice(WORKSPACE_SOURCE_PREFIX.length) };
  }
  return { kind: 'folder', path: value.slice(WORKSPACE_FOLDER_PREFIX.length) };
}

function sourceLabel(source: WorkspaceSourceOption, ref: WorkspaceRef | null): string {
  if (ref !== null && ref.kind === 'source' && ref.sourceId === source.id) {
    return ref.subpath === undefined ? source.name : `${source.name} / ${ref.subpath}`;
  }
  return source.name;
}

export function workspaceOptions(input: {
  sources: WorkspaceSourceOption[];
  workspaceRef: WorkspaceRef | null;
  inheritLabel: string;
  allowInherit?: boolean;
  allowThread?: boolean;
}): SelectOption[] {
  const options: SelectOption[] = [
    ...(input.allowInherit === false
      ? []
      : [{ value: WORKSPACE_INHERIT_VALUE, label: input.inheritLabel }]),
    ...(input.allowThread === false
      ? []
      : [{ value: THREAD_DIR_VALUE, label: 'Thread directory' }]),
    ...input.sources.map((source) => ({
      value: `${WORKSPACE_SOURCE_PREFIX}${source.id}`,
      label: sourceLabel(source, input.workspaceRef),
    })),
    { value: WORKSPACE_BROWSE_VALUE, label: 'Other folder…' },
  ];
  const current = workspaceValueOf(input.workspaceRef);
  if (current !== WORKSPACE_INHERIT_VALUE && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: current });
  }
  return options;
}
