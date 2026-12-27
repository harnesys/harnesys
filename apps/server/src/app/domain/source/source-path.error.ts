import { DomainException } from '@harnesys/brix';

export class SourcePathTakenException extends DomainException {
  constructor(readonly occupantPath: string) {
    super(
      'SOURCE_PATH_TAKEN',
      `Source path is already taken: ${occupantPath}`,
      { occupantPath },
      409,
    );
  }
}

export class SourcePathProtectedException extends DomainException {
  constructor(readonly path: string) {
    super('SOURCE_PATH_PROTECTED', `Source path is protected: ${path}`, { path }, 403);
  }
}

export class SourcePathOwnedByOtherOrgException extends DomainException {
  constructor(
    readonly path: string,
    readonly orgId: string,
  ) {
    super(
      'SOURCE_PATH_OWNED_BY_OTHER_ORG',
      `Source path is owned by another org: ${path}`,
      {
        path,
        orgId,
      },
      403,
    );
  }
}

export class SourcePathNotLocalException extends DomainException {
  constructor(readonly path: string) {
    super(
      'SOURCE_PATH_NOT_LOCAL',
      `Source path is not available on this host: ${path}`,
      { path },
      400,
    );
  }
}

export class SourcePathNotFoundException extends DomainException {
  constructor(
    readonly path: string,
    readonly availablePaths: string[] = [],
  ) {
    super('SOURCE_PATH_NOT_FOUND', `Source path not found: ${path}`, { path, availablePaths }, 404);
  }
}

export class SourcePathIsWorktreeException extends DomainException {
  constructor(readonly path: string) {
    super(
      'SOURCE_PATH_IS_WORKTREE',
      `Source path is a worktree, use the source root: ${path}`,
      { path },
      400,
    );
  }
}

export class SourcePathMissingException extends DomainException {
  constructor(readonly path: string) {
    super('SOURCE_PATH_MISSING', `Source path is missing on disk: ${path}`, { path }, 409);
  }
}

export class LegacyLayoutUnsupportedException extends DomainException {
  constructor(readonly subject: string) {
    super(
      'LEGACY_LAYOUT_UNSUPPORTED',
      `Legacy source layout is unsupported: ${subject}`,
      { subject },
      409,
    );
  }
}

export class SourceOperationInProgressException extends DomainException {
  constructor(
    readonly kind: string,
    readonly sourceName: string | null,
    readonly startedAt: string,
  ) {
    super(
      'SOURCE_OPERATION_IN_PROGRESS',
      `Another operation is in progress: ${kind}`,
      { kind, sourceName, startedAt },
      409,
    );
  }
}

export class SourceOperationLockLostException extends DomainException {
  constructor(readonly operationId: string) {
    super(
      'SOURCE_OPERATION_LOCK_LOST',
      `Source operation lock was lost: ${operationId}`,
      {
        operationId,
      },
      409,
    );
  }
}

export class SourceOperationExpiredException extends DomainException {
  constructor(readonly operationId: string) {
    super(
      'SOURCE_OPERATION_EXPIRED',
      `Source operation expired: ${operationId}`,
      { operationId },
      409,
    );
  }
}

export class SourceDeleteConfirmationMismatchException extends DomainException {
  constructor(readonly paths: string[]) {
    super(
      'SOURCE_DELETE_CONFIRMATION_MISMATCH',
      'Confirmed paths do not match the current source paths',
      { paths },
      409,
    );
  }
}

export class SourceRelocateAmbiguousException extends DomainException {
  constructor(
    readonly sourceId: string,
    readonly paths: string[] = [],
  ) {
    super(
      'SOURCE_RELOCATE_AMBIGUOUS',
      `Source relocation is ambiguous: ${sourceId}`,
      { sourceId, paths },
      409,
    );
  }
}

export class SourceAdoptMismatchException extends DomainException {
  constructor(
    readonly sourceId: string,
    readonly reason: string,
  ) {
    super(
      'SOURCE_ADOPT_MISMATCH',
      `Adopted path does not match source ${sourceId}: ${reason}`,
      {
        sourceId,
        reason,
      },
      409,
    );
  }
}

export class SshRelocateMoveUnsupportedException extends DomainException {
  constructor(readonly sourceId: string) {
    super(
      'SSH_RELOCATE_MOVE_UNSUPPORTED',
      `SSH source cannot be moved, use adopt: ${sourceId}`,
      { sourceId },
      400,
    );
  }
}

export class PathTooLongException extends DomainException {
  constructor(
    readonly path: string,
    readonly maxLength: number,
  ) {
    super(
      'PATH_TOO_LONG',
      `Path exceeds ${maxLength} characters: ${path}`,
      { path, maxLength },
      400,
    );
  }
}

export class SourceDetachedHeadException extends DomainException {
  constructor(readonly sourceId: string) {
    super('SOURCE_DETACHED_HEAD', `Source is on a detached HEAD: ${sourceId}`, { sourceId }, 400);
  }
}

export class SourceUnbornBranchException extends DomainException {
  constructor(readonly sourceId: string) {
    super('SOURCE_UNBORN_BRANCH', `Source has an unborn branch: ${sourceId}`, { sourceId }, 400);
  }
}

export class SourcePrimaryWorktreeMissingException extends DomainException {
  constructor(
    readonly sourceId: string,
    readonly hostId: string,
  ) {
    super(
      'SOURCE_PRIMARY_WORKTREE_MISSING',
      `Source ${sourceId} has no primary worktree on host ${hostId}`,
      { sourceId, hostId },
      409,
    );
  }
}

export class SourceMutationUnsupportedException extends DomainException {
  constructor(readonly reason: string) {
    super(
      'SOURCE_MUTATION_UNSUPPORTED',
      `Source mutation is unsupported: ${reason}`,
      { reason },
      403,
    );
  }
}

export class RunHostUnknownException extends DomainException {
  constructor() {
    super('RUN_HOST_UNKNOWN', 'Run host is unknown for a path operation', undefined, 409);
  }
}

export class HostOfflineException extends DomainException {
  constructor(readonly hostId: string) {
    super('HOST_OFFLINE', `Host is offline: ${hostId}`, { hostId }, 409);
  }
}

export class DefaultSourceBackupUnavailableException extends DomainException {
  constructor(readonly reason: string) {
    super(
      'DEFAULT_SOURCE_BACKUP_UNAVAILABLE',
      `Backup of the default source is unavailable: ${reason}`,
      { reason },
      409,
    );
  }
}

export class LegacyBackupUnsupportedException extends DomainException {
  constructor(readonly version: number | null) {
    super(
      'LEGACY_BACKUP_UNSUPPORTED',
      `Legacy backup format is unsupported: ${version ?? 'unknown'}`,
      { version },
      409,
    );
  }
}

export class ExternalPathRemapRequiredException extends DomainException {
  constructor(
    readonly paths: string[],
    readonly archiveId: string | null,
  ) {
    super(
      'EXTERNAL_PATH_REMAP_REQUIRED',
      'Backup contains external paths that need remapping',
      { paths, archiveId },
      409,
    );
  }
}

export class SourcePathUnavailableException extends DomainException {
  constructor(
    readonly path: string,
    readonly hostNames: string[] = [],
  ) {
    const host = hostNames.length > 0 ? ` on ${hostNames.join(', ')}` : '';
    super(
      'SOURCE_PATH_UNAVAILABLE',
      `Source path is unavailable${host}: ${path}`,
      {
        path,
        hostNames,
      },
      409,
    );
  }
}

export class OrgDataMissingException extends DomainException {
  constructor(readonly orgId: string) {
    super('ORG_DATA_MISSING', `Org data directory is missing: ${orgId}`, { orgId }, 409);
  }
}

export * from './source-branch.error.ts';
