import type { WorkflowWorkspaceRef } from '@harnesys/contracts';
import { CircleDotIcon, FolderGit2Icon, FolderIcon, HistoryIcon, LayersIcon } from 'lucide-react';
import { type Source, sourceHasGitVcs } from '@/shared/api/sources';
import {
  type DirSource,
  FOLDER_PREFIX,
  INHERIT_VALUE,
  SOURCE_PREFIX,
  THREAD_MODE_VALUE,
} from '@/widgets/chat-composer';

export const WORKFLOW_INHERIT_VALUE = 'workflow:inherit';
export const WORKFLOW_ISSUE_VALUE = 'workflow:issue';
export const WORKFLOW_WORKTREE_PER_ITEM_VALUE = 'workflow:worktree-per-item';
export const WORKFLOW_WORKTREE_PREFIX = 'workflow:worktree:';

export type SubpathRef = Extract<WorkflowWorkspaceRef, { kind: 'source' | 'worktree' }>;

export type BrowseTarget =
  | { mode: 'folder'; initialPath?: string; hostId?: string }
  | { mode: 'source'; sourceId: string; root: string; initialPath: string };

export function rootOf(
  sourceId: string,
  sources: Source[],
  dirSources: DirSource[],
): string | null {
  if (!sources.some((source) => source.id === sourceId)) {
    return null;
  }
  return dirSources.find((entry) => entry.source.id === sourceId)?.absoluteRoot ?? null;
}

export function triggerSummary(
  workspace: WorkflowWorkspaceRef | undefined,
  sources: Source[],
  subpathRoot: string | null,
  worktreeBranch: string | undefined,
): { label: string; detail?: string; icon: typeof FolderIcon } {
  if (workspace === undefined) {
    return { label: 'Use agent default', icon: HistoryIcon };
  }
  if (workspace.kind === 'inherit') {
    return { label: 'Inherit from run', icon: HistoryIcon };
  }
  if (workspace.kind === 'thread') {
    return { label: 'Thread workspace', icon: FolderIcon };
  }
  if (workspace.kind === 'issue') {
    return { label: 'Issue snapshot', icon: CircleDotIcon };
  }
  if (workspace.kind === 'worktree-per-item') {
    return { label: 'Worktree per item', icon: LayersIcon };
  }
  if (workspace.kind === 'folder') {
    const name = workspace.path.split('/').filter(Boolean).pop() ?? workspace.path;
    return { label: name, detail: workspace.path, icon: FolderIcon };
  }
  const source = sources.find((entry) => entry.id === workspace.sourceId);
  const sourceName = source?.name ?? workspace.sourceId;
  const icon = source !== undefined && sourceHasGitVcs(source) ? FolderGit2Icon : FolderIcon;
  if (workspace.kind === 'worktree') {
    const branch = worktreeBranch ?? workspace.worktreeId;
    const suffix = workspace.subpath ? ` / ${workspace.subpath}` : '';
    return { label: `${sourceName} / ${branch}${suffix}`, detail: subpathRoot ?? undefined, icon };
  }
  const suffix = workspace.subpath ? ` / ${workspace.subpath}` : '';
  return { label: `${sourceName}${suffix}`, detail: subpathRoot ?? undefined, icon };
}

export function workflowWorkspaceValueOf(ref: WorkflowWorkspaceRef | undefined): string {
  if (ref === undefined) {
    return INHERIT_VALUE;
  }
  switch (ref.kind) {
    case 'inherit':
      return WORKFLOW_INHERIT_VALUE;
    case 'thread':
      return THREAD_MODE_VALUE;
    case 'issue':
      return WORKFLOW_ISSUE_VALUE;
    case 'worktree-per-item':
      return WORKFLOW_WORKTREE_PER_ITEM_VALUE;
    case 'folder':
      return `${FOLDER_PREFIX}${ref.path}`;
    case 'worktree':
      return `${WORKFLOW_WORKTREE_PREFIX}${ref.sourceId}:${ref.worktreeId}`;
    case 'source':
      return `${SOURCE_PREFIX}${ref.sourceId}`;
  }
}

export function subpathRefOf(ref: WorkflowWorkspaceRef | undefined): SubpathRef | null {
  if (ref !== undefined && (ref.kind === 'source' || ref.kind === 'worktree')) {
    return ref;
  }
  return null;
}

export function withSubpath(ref: SubpathRef, subpath: string | undefined): SubpathRef {
  if (ref.kind === 'worktree') {
    return {
      kind: 'worktree',
      sourceId: ref.sourceId,
      worktreeId: ref.worktreeId,
      ...(subpath === undefined ? {} : { subpath }),
    };
  }
  return {
    kind: 'source',
    sourceId: ref.sourceId,
    ...(subpath === undefined ? {} : { subpath }),
  };
}

export function sourceWithSubpath(
  subpathRef: SubpathRef | null,
  sourceId: string,
): WorkflowWorkspaceRef {
  const subpath =
    subpathRef !== null && subpathRef.sourceId === sourceId ? subpathRef.subpath : undefined;
  return { kind: 'source', sourceId, ...(subpath === undefined ? {} : { subpath }) };
}

export function subpathDraftState(draft: string): { invalid: boolean; trimmed: string } {
  const raw = draft.trim();
  const invalid = raw.startsWith('/') || raw.split('/').includes('..');
  return { invalid, trimmed: raw.replace(/^\/+|\/+$/g, '') };
}

export function relativeSubpath(root: string, selected: string): string {
  if (selected === root) {
    return '';
  }
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return selected.startsWith(prefix) ? selected.slice(prefix.length) : '';
}
