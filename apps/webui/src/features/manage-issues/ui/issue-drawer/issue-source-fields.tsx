import type { IssueWorktreeRef, Source, WorkspaceRef } from '@harnesys/contracts';
import type { BoardStatus } from '@harnesys/studio-shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { selfNodeCached } from '@/shared/api/fleet';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { listGitBranches, listSources } from '@/shared/api/sources';
import { Label } from '@/shared/ui/label';
import { SubfolderInput } from '@/shared/ui/subfolder-input';
import { FolderBrowserDialog } from '@/widgets/folder-browser';
import { type IssueBranchCreateInput, IssueBranchField } from './issue-branch-field';
import { SourcePicker } from './issue-source-inputs';
import { IssueWorktreeCard } from './issue-worktree-card';

export interface IssueSourceFieldsValue {
  sourceId: string;
  workspaceSubpath: string | null;
  branch: string | null;
}

function relativeToRoot(path: string | undefined, root: string | null): string | null | undefined {
  if (path === undefined || root === null) {
    return undefined;
  }
  if (path === root) {
    return null;
  }
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined;
}

export function IssueSourceFields({
  orgId,
  issueId = null,
  value,
  disabled = false,
  attachedBranch = null,
  branchNameSeed = '',
  busy = false,
  creating = false,
  worktree = null,
  worktreeOnStatus = null,
  agentDefaultWorkspaceRef = null,
  statuses,
  onChange,
  onCreateBranch,
  onCreateWorktree,
  onWorktreeOnStatusChange,
}: {
  orgId: string;
  issueId?: string | null;
  value: IssueSourceFieldsValue;
  disabled?: boolean;
  attachedBranch?: string | null;
  branchNameSeed?: string;
  busy?: boolean;
  creating?: boolean;
  worktree?: IssueWorktreeRef | null;
  worktreeOnStatus?: string | null;
  agentDefaultWorkspaceRef?: WorkspaceRef | null;
  statuses?: BoardStatus[];
  onChange: (value: IssueSourceFieldsValue) => void;
  onCreateBranch?: (input: IssueBranchCreateInput) => void;
  onCreateWorktree?: () => void;
  onWorktreeOnStatusChange?: (statusKey: string | null) => void;
}) {
  const { data: sourcesData } = useQuery({
    queryKey: ['sources', orgId],
    queryFn: () => listSources(orgId),
  });
  const sources: Source[] = sourcesData?.sources ?? [];
  const isDefault = sources.find((source) => source.isDefault) ?? null;
  const effectiveSourceId = value.sourceId || isDefault?.id || '';
  const selected = sources.find((source) => source.id === effectiveSourceId) ?? null;
  const [browseOpen, setBrowseOpen] = useState(false);
  const [subpathDraft, setSubpathDraft] = useState<string | null>(null);
  const subpath = subpathDraft ?? value.workspaceSubpath ?? '';
  const trimmedSubpath = subpath.trim();
  const subpathInvalid = trimmedSubpath.startsWith('/') || trimmedSubpath.split('/').includes('..');
  const savedSubpath = value.workspaceSubpath ?? '';
  const applySubpath = (next: string | null): void => {
    setSubpathDraft(null);
    const trimmed = next?.trim() ?? '';
    onChange({
      ...value,
      workspaceSubpath: trimmed === '' ? null : trimmed,
    });
  };
  const commitSubpath = (): void => {
    if (trimmedSubpath === savedSubpath) {
      setSubpathDraft(null);
      return;
    }
    if (!subpathInvalid) {
      applySubpath(subpath);
    }
  };

  const locations = useQueries({
    queries: sources.map((source) => ({
      queryKey: sourceLocationQueryKey(source.id),
      queryFn: () => getSourceLocation(source.id),
      enabled: sources.length > 0,
      staleTime: 600000,
    })),
  });
  const selectedLocation = useQuery({
    queryKey: sourceLocationQueryKey(effectiveSourceId),
    queryFn: () => getSourceLocation(effectiveSourceId),
    enabled: Boolean(effectiveSourceId),
    staleTime: 600000,
  });
  const sourceRoot = selectedLocation.data?.path ?? null;
  const sourcePaths = locations.map((location) => location.data?.path);
  const resolvedSubpath = trimmedSubpath.replace(/^\/+|\/+$/g, '');

  const hostId = selfNodeCached() ?? '';
  const branchesQuery = useQuery({
    queryKey: ['git-branches', orgId, effectiveSourceId, hostId],
    queryFn: () => listGitBranches(orgId, effectiveSourceId, hostId),
    enabled: selected?.vcs != null && Boolean(hostId),
  });
  const branches = branchesQuery.data?.branches ?? [];
  const activeBranch = branchesQuery.data?.activeBranch ?? null;
  const displayBranches =
    attachedBranch && !branches.includes(attachedBranch) ? [...branches, attachedBranch] : branches;

  const onSourceChange = (next: string): void => {
    if (!next || next === effectiveSourceId) {
      return;
    }
    setSubpathDraft(null);
    onChange({ sourceId: next, workspaceSubpath: null, branch: null });
  };
  const onBrowseResolve = (path: string | undefined): void => {
    setBrowseOpen(false);
    const relative = relativeToRoot(path, sourceRoot);
    if (relative !== undefined) {
      applySubpath(relative);
    }
  };
  const hasGit = selected !== null && selected.vcs != null;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label className="font-medium text-muted-foreground text-xs">Source</Label>
        <div className="flex items-center gap-1.5">
          <SourcePicker
            sources={sources}
            paths={sourcePaths}
            selectedId={effectiveSourceId}
            disabled={disabled}
            onSelect={onSourceChange}
          />
          <SubfolderInput
            value={subpath}
            invalid={subpathInvalid}
            disabled={disabled}
            ariaLabel="Issue workspace subfolder"
            suggestion={issueId ? `issues/${issueId.slice(0, 8)}` : null}
            onSuggest={() => {
              if (issueId) {
                applySubpath(`issues/${issueId.slice(0, 8)}`);
              }
            }}
            onChange={setSubpathDraft}
            onBlur={commitSubpath}
            onBrowse={() => setBrowseOpen(true)}
            browseDisabled={selected === null || sourceRoot === null}
          />
        </div>
        <SubfolderHint
          sourceRoot={sourceRoot}
          resolvedSubpath={resolvedSubpath}
          invalid={subpathInvalid}
        />
      </div>

      {selected ? (
        <SourceTracking
          selected={selected}
          hasGit={hasGit}
          value={value}
          disabled={disabled}
          attachedBranch={attachedBranch}
          branchNameSeed={branchNameSeed}
          branches={displayBranches}
          activeBranch={activeBranch}
          branchesError={branchesQuery.isError}
          busy={busy}
          creating={creating}
          worktree={worktree}
          worktreeOnStatus={worktreeOnStatus}
          agentDefaultWorkspaceRef={agentDefaultWorkspaceRef}
          statuses={statuses}
          onChange={onChange}
          onCreateBranch={onCreateBranch}
          onCreateWorktree={onCreateWorktree}
          onWorktreeOnStatusChange={onWorktreeOnStatusChange}
        />
      ) : null}
      {browseOpen && selected && sourceRoot !== null ? (
        <FolderBrowserDialog
          orgId={orgId}
          nodeLabel={selected.name}
          initialPath={sourceRoot}
          rootPath={sourceRoot}
          onResolve={onBrowseResolve}
        />
      ) : null}
    </div>
  );
}

function SubfolderHint({
  sourceRoot,
  resolvedSubpath,
  invalid,
}: {
  sourceRoot: string | null;
  resolvedSubpath: string;
  invalid: boolean;
}) {
  return (
    <>
      {sourceRoot ? (
        <p className="truncate font-mono text-[11px] text-muted-foreground" title={sourceRoot}>
          {sourceRoot}
          {resolvedSubpath ? `/${resolvedSubpath}` : ''}
        </p>
      ) : null}
      {invalid ? (
        <p className="text-destructive text-xs">
          Subfolder must be relative and must not contain ".."
        </p>
      ) : (
        <p className="text-muted-foreground text-xs">
          Runs inside this subfolder of the issue source, created on the first run. Every agent the
          issue is handed to works here. Saved on Enter or when you leave the field.
        </p>
      )}
    </>
  );
}

function SourceTracking({
  selected,
  hasGit,
  value,
  disabled,
  attachedBranch,
  branchNameSeed,
  branches,
  activeBranch,
  branchesError,
  busy,
  creating,
  worktree,
  worktreeOnStatus,
  agentDefaultWorkspaceRef,
  statuses,
  onChange,
  onCreateBranch,
  onCreateWorktree,
  onWorktreeOnStatusChange,
}: {
  selected: Source;
  hasGit: boolean;
  value: IssueSourceFieldsValue;
  disabled: boolean;
  attachedBranch: string | null;
  branchNameSeed: string;
  branches: string[];
  activeBranch: string | null;
  branchesError: boolean;
  busy: boolean;
  creating: boolean;
  worktree: IssueWorktreeRef | null;
  worktreeOnStatus: string | null;
  agentDefaultWorkspaceRef: WorkspaceRef | null;
  statuses?: BoardStatus[];
  onChange: (value: IssueSourceFieldsValue) => void;
  onCreateBranch?: (input: IssueBranchCreateInput) => void;
  onCreateWorktree?: () => void;
  onWorktreeOnStatusChange?: (statusKey: string | null) => void;
}) {
  if (!hasGit) {
    return (
      <div className="space-y-1">
        <p className="text-muted-foreground text-xs">
          Git not detected — initialize the repository from the Git section actions to use
          worktrees.
        </p>
        <p className="text-muted-foreground text-xs" data-testid="issue-run-location">
          Every run on this issue, by any agent, works in{' '}
          <span className="font-mono text-foreground">{selected.name}</span>.
        </p>
      </div>
    );
  }
  return (
    <>
      <IssueBranchField
        branches={branches}
        activeBranch={activeBranch}
        attachedBranch={attachedBranch}
        branch={value.branch}
        disabled={disabled}
        hasError={branchesError}
        busy={busy}
        branchNameSeed={branchNameSeed}
        onChange={(branch) => onChange({ ...value, branch })}
        onCreateBranch={onCreateBranch}
      />
      <IssueWorktreeCard
        branch={value.branch ?? attachedBranch}
        worktree={worktree}
        activeBranch={activeBranch}
        statuses={statuses}
        sourceId={selected.id}
        sourceName={selected.name}
        workspaceSubpath={value.workspaceSubpath}
        agentDefaultWorkspaceRef={agentDefaultWorkspaceRef}
        worktreeOnStatus={worktreeOnStatus}
        busy={busy}
        creating={creating}
        onCreateWorktree={onCreateWorktree}
        onWorktreeOnStatusChange={onWorktreeOnStatusChange}
      />
    </>
  );
}
