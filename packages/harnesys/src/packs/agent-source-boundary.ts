export interface AgentSourceErrorContext {
  path?: string;
  sourceName?: string;
  availablePaths?: readonly string[];
}

interface DomainErrorLike {
  name?: unknown;
  errorCode?: unknown;
  details?: unknown;
}

function domainErrorOf(err: unknown): DomainErrorLike | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  return err as DomainErrorLike;
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function detailsOf(err: DomainErrorLike): Record<string, unknown> {
  const details = err.details;
  return typeof details === 'object' && details !== null
    ? (details as Record<string, unknown>)
    : {};
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function pathOf(err: DomainErrorLike, context: AgentSourceErrorContext): string {
  const details = detailsOf(err);
  return (
    textOf(details.path) ??
    textOf(details.occupantPath) ??
    textOf(details.subject) ??
    context.path ??
    'the requested path'
  );
}

function branchOf(err: DomainErrorLike): string {
  const branch = textOf(detailsOf(err).branch);
  return branch === null ? 'the requested branch' : `branch ${branch}`;
}

function availableText(context: AgentSourceErrorContext): string {
  const available = context.availablePaths?.filter((entry) => entry.trim() !== '') ?? [];
  return available.length === 0
    ? 'Use source_list or sources (action "list") to see the paths available on this host.'
    : `Available: ${available.join(', ')}.`;
}

function subjectOf(context: AgentSourceErrorContext): string {
  if (context.sourceName !== undefined) {
    return context.path === undefined
      ? `source ${context.sourceName}`
      : `source ${context.sourceName} (${context.path})`;
  }
  return context.path ?? 'the source';
}

function messageFor(
  code: string,
  err: DomainErrorLike,
  context: AgentSourceErrorContext,
): string | null {
  const details = detailsOf(err);
  switch (code) {
    case 'RUN_HOST_UNKNOWN':
      return 'The run host is unknown, so source paths cannot be resolved. Report this to the user instead of retrying.';
    case 'SOURCE_PATH_NOT_FOUND':
      return `No source matches ${pathOf(err, context)}. ${availableText(context)}`;
    case 'SOURCE_PATH_IS_WORKTREE':
      return `${pathOf(err, context)} is a worktree path, not a source root. Pass the source root from source_list. To work with files inside a worktree, use grep/glob/read_file on that path instead.`;
    case 'SOURCE_PATH_NOT_LOCAL':
      return `${pathOf(err, context)} belongs to another host and is not available on this run host. Use the path that source_list shows for this host.`;
    case 'SOURCE_PATH_UNAVAILABLE': {
      const hosts = stringsOf(details.hostNames);
      const suffix = hosts.length === 0 ? '' : ` (hosts: ${hosts.join(', ')})`;
      return `${pathOf(err, context)} is not available on this host${suffix}. Use a source path that exists on the run host.`;
    }
    case 'SOURCE_PATH_TAKEN':
      return `A source is already attached at ${pathOf(err, context)}.`;
    case 'SOURCE_PATH_PROTECTED':
      return `${pathOf(err, context)} is a protected system folder. Choose another folder.`;
    case 'SOURCE_PATH_OWNED_BY_OTHER_ORG':
      return `${pathOf(err, context)} belongs to another organization.`;
    case 'SOURCE_PATH_INVALID':
      return `${pathOf(err, context)} is not a valid source path. Use an absolute path to an existing folder on this host.`;
    case 'SOURCE_PATH_MISSING':
      return `${pathOf(err, context)} is missing on disk. Ask the user to restore or relocate the source.`;
    case 'LEGACY_LAYOUT_UNSUPPORTED':
      return 'This source uses a legacy layout that path tools cannot use. Ask the user to relocate it on the Sources page.';
    case 'LEGACY_BACKUP_UNSUPPORTED':
      return 'This backup uses a legacy format that is not supported. Ask the user to create a new backup.';
    case 'SOURCE_OPERATION_IN_PROGRESS':
      return 'Another source operation is in progress for this source. Retry in a moment.';
    case 'SOURCE_OPERATION_LOCK_LOST':
    case 'SOURCE_OPERATION_EXPIRED':
      return 'The source operation lock expired before the operation finished. Retry once.';
    case 'WORKTREE_NOT_CLEAN':
      return 'The worktree has uncommitted changes. Commit or discard them before retrying.';
    case 'WORKTREE_BUSY':
      return 'The worktree is busy with another run. Wait for it to finish and retry.';
    case 'WORKTREE_RESERVED':
      return `The worktree is reserved by ${textOf(details.issueTitle) ?? 'another issue'}.`;
    case 'BRANCH_IN_USE':
      return `${branchOf(err)} is already checked out in another worktree. Pick a different branch.`;
    case 'BRANCH_SWITCH_TARGET_UNSUPPORTED':
      return `Cannot switch to ${branchOf(err)}.`;
    case 'BRANCH_NOT_FOUND':
      return `${branchOf(err)} does not exist in this repository.`;
    case 'BRANCH_NAME_INVALID':
      return 'The branch name is not valid.';
    case 'BRANCH_HAS_NO_COMMITS':
      return `${branchOf(err)} has no commits yet. Commit once before creating a worktree.`;
    case 'SOURCE_DETACHED_HEAD':
      return 'The source is on a detached HEAD. Check out a branch before retrying.';
    case 'SOURCE_UNBORN_BRANCH':
      return 'The source branch has no commits yet. Commit once before retrying.';
    case 'SOURCE_PRIMARY_WORKTREE_MISSING':
      return 'The source has no primary worktree on this host. Ask the user to repair the source on the Sources page.';
    case 'SOURCE_NOT_READY':
      return 'The source is not ready on this host yet. Ask the user to finish materializing it on the Sources page.';
    case 'SOURCE_MATERIALIZATION_ABSENT':
      return 'The source has no copy on this host. Ask the user to materialize it on the Sources page.';
    case 'SOURCE_MATERIALIZATION_FAILED':
      return 'Materializing the source failed on this host. Ask the user to retry it on the Sources page.';
    case 'SOURCE_CAPABILITY_UNAVAILABLE':
      return textOf(details.remedy) ?? 'This source does not support the requested operation.';
    case 'SOURCE_HOST_MISMATCH':
      return 'The source belongs to a different host than this run.';
    case 'HOST_OFFLINE':
      return 'The host that owns this source is offline. Wait for it to come online and retry.';
    case 'DEFAULT_SOURCE_DETACH_FORBIDDEN':
      return 'The default source cannot be detached. Make another source the default first.';
    case 'SOURCE_MUTATION_UNSUPPORTED':
      return textOf(details.reason) ?? 'Source changes are not supported on this host.';
    case 'SSH_RELOCATE_MOVE_UNSUPPORTED':
      return 'SSH sources can be adopted at a new path, not moved.';
    case 'SOURCE_DELETE_CONFIRMATION_MISMATCH':
      return 'The confirmed paths do not match the current source paths. Re-read the source and confirm again.';
    case 'SOURCE_RELOCATE_AMBIGUOUS':
      return 'The source relocation target is ambiguous. Ask the user to pick one path.';
    case 'SOURCE_ADOPT_MISMATCH':
      return `The adopted folder does not match the source: ${textOf(details.reason) ?? 'contents differ'}.`;
    case 'EXTERNAL_PATH_REMAP_REQUIRED':
      return 'The backup contains external paths that must be remapped before it can be restored.';
    case 'PATH_TOO_LONG':
      return `${pathOf(err, context)} is too long for this filesystem. Choose a shorter path.`;
    case 'DEFAULT_SOURCE_BACKUP_UNAVAILABLE':
      return `The backup of the default source is unavailable: ${textOf(details.reason) ?? 'backup storage is not configured'}.`;
    default:
      return null;
  }
}

const SOURCE_ERROR_CODES = new Set([
  'RUN_HOST_UNKNOWN',
  'SOURCE_PATH_NOT_FOUND',
  'SOURCE_PATH_IS_WORKTREE',
  'SOURCE_PATH_NOT_LOCAL',
  'SOURCE_PATH_UNAVAILABLE',
  'SOURCE_PATH_TAKEN',
  'SOURCE_PATH_PROTECTED',
  'SOURCE_PATH_OWNED_BY_OTHER_ORG',
  'SOURCE_PATH_INVALID',
  'SOURCE_PATH_MISSING',
  'LEGACY_LAYOUT_UNSUPPORTED',
  'LEGACY_BACKUP_UNSUPPORTED',
  'SOURCE_OPERATION_IN_PROGRESS',
  'SOURCE_OPERATION_LOCK_LOST',
  'SOURCE_OPERATION_EXPIRED',
  'WORKTREE_NOT_CLEAN',
  'WORKTREE_BUSY',
  'WORKTREE_RESERVED',
  'BRANCH_IN_USE',
  'BRANCH_SWITCH_TARGET_UNSUPPORTED',
  'BRANCH_NOT_FOUND',
  'BRANCH_NAME_INVALID',
  'BRANCH_HAS_NO_COMMITS',
  'SOURCE_DETACHED_HEAD',
  'SOURCE_UNBORN_BRANCH',
  'SOURCE_PRIMARY_WORKTREE_MISSING',
  'SOURCE_NOT_READY',
  'SOURCE_MATERIALIZATION_ABSENT',
  'SOURCE_MATERIALIZATION_FAILED',
  'SOURCE_CAPABILITY_UNAVAILABLE',
  'SOURCE_HOST_MISMATCH',
  'HOST_OFFLINE',
  'DEFAULT_SOURCE_DETACH_FORBIDDEN',
  'SOURCE_MUTATION_UNSUPPORTED',
  'SSH_RELOCATE_MOVE_UNSUPPORTED',
  'SOURCE_DELETE_CONFIRMATION_MISMATCH',
  'SOURCE_RELOCATE_AMBIGUOUS',
  'SOURCE_ADOPT_MISMATCH',
  'EXTERNAL_PATH_REMAP_REQUIRED',
  'PATH_TOO_LONG',
  'DEFAULT_SOURCE_BACKUP_UNAVAILABLE',
]);

export function isSourceDomainError(err: unknown): boolean {
  const domainError = domainErrorOf(err);
  if (domainError === null) {
    return false;
  }
  const name = textOf(domainError.name);
  if (
    name === 'SourceNotFoundException' ||
    name === 'WorktreeNotFoundException' ||
    name === 'SourcePathInvalidException'
  ) {
    return true;
  }
  const code = textOf(domainError.errorCode);
  return code !== null && SOURCE_ERROR_CODES.has(code);
}

export function agentSourceErrorMessage(
  err: unknown,
  context: AgentSourceErrorContext = {},
): string {
  const domainError = domainErrorOf(err);
  if (domainError !== null) {
    const name = textOf(domainError.name);
    if (name === 'SourceNotFoundException') {
      return `The source ${context.sourceName === undefined ? 'is no longer available' : `"${context.sourceName}" is no longer available`}. Read source_list or call sources with action "list" again.`;
    }
    if (name === 'WorktreeNotFoundException') {
      return 'The worktree is no longer available. Ask the user to create it again or pass a different branch.';
    }
    if (name === 'SourcePathInvalidException') {
      return `${pathOf(domainError, context)} is not a valid source path. Use an absolute path to an existing folder on this host.`;
    }
    const code = textOf(domainError.errorCode);
    if (code !== null) {
      const mapped = messageFor(code, domainError, context);
      if (mapped !== null) {
        return mapped;
      }
    }
  }
  return `The source operation failed for ${subjectOf(context)}. Read source_list or call sources with action "list" and report the failure; do not retry blindly.`;
}

export function agentSourceError(
  err: unknown,
  context: AgentSourceErrorContext = {},
): { error: string } {
  return { error: agentSourceErrorMessage(err, context) };
}
