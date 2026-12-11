import { DomainException } from '@harnesys/brix';

export class WorktreeReservedException extends DomainException {
  constructor(
    readonly worktreeId: string,
    readonly issueTitle: string | null,
  ) {
    super(
      'WORKTREE_RESERVED',
      `Worktree ${worktreeId} is reserved by an issue`,
      { worktreeId, issueTitle },
      409,
    );
  }
}

export class WorktreeBusyException extends DomainException {
  constructor(
    readonly worktreeId: string,
    readonly reason: string,
  ) {
    super(
      'WORKTREE_BUSY',
      `Worktree ${worktreeId} is busy: ${reason}`,
      { worktreeId, reason },
      409,
    );
  }
}

export class WorktreeSwitchConflictException extends DomainException {
  constructor(
    readonly worktreeId: string,
    readonly detail: string,
  ) {
    super(
      'WORKTREE_SWITCH_CONFLICT',
      `Branch switch conflicts with local files: ${detail}`,
      { worktreeId, detail },
      409,
    );
  }
}

export class BranchSwitchTargetUnsupportedException extends DomainException {
  constructor(readonly branch: string) {
    super(
      'BRANCH_SWITCH_TARGET_UNSUPPORTED',
      `Branch switch target is unsupported: ${branch}`,
      { branch },
      400,
    );
  }
}

export class BranchNameInvalidException extends DomainException {
  constructor(readonly branch: string) {
    super('BRANCH_NAME_INVALID', `Invalid branch name: ${branch}`, { branch }, 400);
  }
}

export class BranchNotFoundException extends DomainException {
  constructor(readonly branch: string) {
    super('BRANCH_NOT_FOUND', `Branch not found: ${branch}`, { branch }, 404);
  }
}

export class BranchHasNoCommitsException extends DomainException {
  constructor(
    readonly repoPath: string,
    readonly branch: string,
  ) {
    super(
      'BRANCH_HAS_NO_COMMITS',
      `Branch has no commits yet: ${branch}`,
      { repoPath, branch },
      409,
    );
  }
}
