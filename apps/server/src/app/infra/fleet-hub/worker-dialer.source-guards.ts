export function isSourceMaterializeCommand(value: unknown): value is {
  type: 'SOURCE_MATERIALIZE';
  operationId: string;
  sourceId: string;
  sourceRevision: number;
  projectionRevision: number;
  sourcePath: string;
  destinationPath: string;
  worktreeId?: string;
  branch?: string;
  secretName?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_MATERIALIZE' &&
    typeof record.operationId === 'string' &&
    typeof record.sourceId === 'string' &&
    typeof record.sourceRevision === 'number' &&
    typeof record.projectionRevision === 'number' &&
    typeof record.sourcePath === 'string' &&
    typeof record.destinationPath === 'string' &&
    (record.worktreeId === undefined || typeof record.worktreeId === 'string') &&
    (record.secretName === undefined || typeof record.secretName === 'string')
  );
}

export function isSourceAttachCommand(value: unknown): value is {
  type: 'SOURCE_ATTACH';
  operationId: string;
  sourceId: string;
  localPath: string;
  pathKey: string;
  layoutVersion: 2;
  branch: string | null;
  baseCommit: string | null;
  revision: number;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_ATTACH' &&
    typeof record.operationId === 'string' &&
    typeof record.sourceId === 'string' &&
    typeof record.localPath === 'string' &&
    typeof record.pathKey === 'string' &&
    record.layoutVersion === 2 &&
    (record.branch === null || typeof record.branch === 'string') &&
    (record.baseCommit === null || typeof record.baseCommit === 'string') &&
    typeof record.revision === 'number'
  );
}

export function isSourceRefreshCommand(value: unknown): value is {
  type: 'SOURCE_REFRESH';
  operationId: string;
  sourceId: string;
  sourceRevision: number;
  projectionRevision: number;
  repoPath: string;
  worktreePath: string;
  worktreeId?: string;
  secretName?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_REFRESH' &&
    typeof record.operationId === 'string' &&
    typeof record.sourceId === 'string' &&
    typeof record.sourceRevision === 'number' &&
    typeof record.projectionRevision === 'number' &&
    typeof record.repoPath === 'string' &&
    typeof record.worktreePath === 'string' &&
    (record.worktreeId === undefined || typeof record.worktreeId === 'string') &&
    (record.secretName === undefined || typeof record.secretName === 'string')
  );
}

export function isSourceWorktreeCreateCommand(value: unknown): value is {
  type: 'SOURCE_WORKTREE_CREATE';
  operationId: string;
  sourceId: string;
  sourceRevision: number;
  repoPath: string;
  worktreePath: string;
  worktreeId: string;
  branch: string;
  createBranch: boolean;
  from?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_WORKTREE_CREATE' &&
    typeof record.operationId === 'string' &&
    typeof record.sourceId === 'string' &&
    typeof record.sourceRevision === 'number' &&
    typeof record.repoPath === 'string' &&
    typeof record.worktreePath === 'string' &&
    typeof record.worktreeId === 'string' &&
    typeof record.branch === 'string' &&
    typeof record.createBranch === 'boolean'
  );
}

export function isSourceWorktreeRemoveCommand(value: unknown): value is {
  type: 'SOURCE_WORKTREE_REMOVE';
  operationId: string;
  sourceId: string;
  sourceRevision: number;
  repoPath: string;
  worktreePath: string;
  worktreeId: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_WORKTREE_REMOVE' &&
    typeof record.operationId === 'string' &&
    typeof record.sourceId === 'string' &&
    typeof record.sourceRevision === 'number' &&
    typeof record.repoPath === 'string' &&
    typeof record.worktreePath === 'string' &&
    typeof record.worktreeId === 'string'
  );
}

export function isSourceSwitchBranchCommand(value: unknown): value is {
  type: 'SOURCE_SWITCH_BRANCH';
  operationId: string;
  repoPath: string;
  worktreePath: string;
  branch: string;
  createFrom?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_SWITCH_BRANCH' &&
    typeof record.operationId === 'string' &&
    typeof record.repoPath === 'string' &&
    typeof record.worktreePath === 'string' &&
    typeof record.branch === 'string' &&
    (record.createFrom === undefined || typeof record.createFrom === 'string')
  );
}

export function isSourceOperationHeartbeatCommand(value: unknown): value is {
  type: 'SOURCE_OPERATION_HEARTBEAT';
  operationId: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.type === 'SOURCE_OPERATION_HEARTBEAT' && typeof record.operationId === 'string';
}

export function isSourceCancelCommand(value: unknown): value is {
  type: 'SOURCE_CANCEL';
  operationId: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.type === 'SOURCE_CANCEL' && typeof record.operationId === 'string';
}

export function isSourceRepoStateCommand(value: unknown): value is {
  type: 'SOURCE_REPO_STATE';
  operationId: string;
  repoPath: string;
  worktreePath?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_REPO_STATE' &&
    typeof record.operationId === 'string' &&
    typeof record.repoPath === 'string' &&
    (record.worktreePath === undefined || typeof record.worktreePath === 'string')
  );
}

export function isSourceRemoveCommand(value: unknown): value is {
  type: 'SOURCE_REMOVE';
  operationId: string;
  paths: string[];
  deleteFiles: boolean;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_REMOVE' &&
    typeof record.operationId === 'string' &&
    Array.isArray(record.paths) &&
    record.paths.every((path) => typeof path === 'string') &&
    typeof record.deleteFiles === 'boolean'
  );
}

export function isSourceRelocateCommand(value: unknown): value is {
  type: 'SOURCE_RELOCATE';
  operationId: string;
  mode: 'move' | 'adopt';
  oldPath: string;
  newPath: string;
  worktrees: Array<{ id: string; oldPath: string; newPath: string }>;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'SOURCE_RELOCATE' &&
    typeof record.operationId === 'string' &&
    (record.mode === 'move' || record.mode === 'adopt') &&
    typeof record.oldPath === 'string' &&
    typeof record.newPath === 'string' &&
    Array.isArray(record.worktrees) &&
    record.worktrees.every(
      (entry) =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as Record<string, unknown>).id === 'string' &&
        typeof (entry as Record<string, unknown>).oldPath === 'string' &&
        typeof (entry as Record<string, unknown>).newPath === 'string',
    )
  );
}
