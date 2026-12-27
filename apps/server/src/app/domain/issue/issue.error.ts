import {
  BusinessRuleException,
  ConflictException,
  DomainException,
  EntityNotFoundException,
  ValidationException,
} from '@harnesys/brix';

export class IssueBoardNotFoundException extends EntityNotFoundException {
  constructor(boardId: string) {
    super(
      `Issue board not found: ${boardId} — create the board first (board action "create") or pick a boardId from issue_board_list`,
      { boardId },
    );
  }
}

export class IssueNotFoundException extends EntityNotFoundException {
  constructor(issueId: string) {
    super(`Issue not found: ${issueId}`, { issueId });
  }
}

export class IssueLabelNotFoundException extends EntityNotFoundException {
  constructor(labelId: string) {
    super(`Issue label not found: ${labelId}`, { labelId });
  }
}

export class IssueAttachmentNotFoundException extends EntityNotFoundException {
  constructor(attachmentId: string) {
    super(`Issue attachment not found: ${attachmentId}`, { attachmentId });
  }
}

export class InvalidIssueTransitionException extends ConflictException {
  constructor(from: string, to: string) {
    super(`Invalid issue transition: ${from} -> ${to}`, { from, to });
  }
}

export class IssueBoardArchivedException extends ConflictException {
  constructor(boardId: string) {
    super(`Issue board is archived: ${boardId}`, { boardId });
  }
}

export class IssueArchivedException extends ConflictException {
  constructor(issueId: string) {
    super(`Issue is archived: ${issueId}`, { issueId });
  }
}

export class IssueDependencyCycleException extends BusinessRuleException {
  constructor() {
    super('Issue dependency would create a blocks cycle', { code: 'DEPENDENCY_CYCLE' });
  }
}

export class IssueParentCycleException extends ValidationException {
  constructor() {
    super('Issue parent would create a hierarchy cycle', { code: 'PARENT_CYCLE' });
  }
}

export class IssueValidationException extends ValidationException {
  constructor(message: string) {
    super(message);
  }
}

export class IssueExecutionActiveException extends ConflictException {
  constructor(issueId: string, executionId: string, runId: string | null) {
    super(
      `Issue already has an active execution: ${issueId}${
        runId === null ? '' : ` (run ${runId})`
      }; the card keeps one run at a time — wait for it to settle, or move the card to a finished or cancelled column to stop it`,
      { issueId, executionId, runId },
    );
  }
}

export class IssueHandoffBlockedException extends DomainException {
  constructor(issueId: string, reason: string) {
    super('ISSUE_HANDOFF_BLOCKED', reason, { issueId, reason }, 422);
  }
}

export class IssueWorktreeBoundException extends ConflictException {
  constructor(issueId: string, worktreeId: string) {
    super(`Issue worktree is bound and cannot be re-linked: ${issueId}`, { issueId, worktreeId });
  }
}

export class IssueVerdictRequiresActiveRunException extends ConflictException {
  constructor(issueId: string, runId: string) {
    super(
      `A verdict needs the caller's active run: no active execution for issue ${issueId} run ${runId}; record the verdict before the run settles`,
      { code: 'IssueVerdictRequiresActiveRun', issueId, runId },
    );
  }
}

export class IssueVerdictSettledException extends ConflictException {
  constructor(issueId: string, runId: string) {
    super(`Run ${runId} of issue ${issueId} already settled; the verdict is final for this run`, {
      code: 'IssueVerdictSettled',
      issueId,
      runId,
    });
  }
}

export class IssueHasActiveRunException extends ConflictException {
  constructor(issueId: string) {
    super(`Issue has an active run: ${issueId}; stop it or retry with stopActiveRun`, {
      code: 'IssueHasActiveRun',
      issueId,
    });
  }
}

export class IssueAssignedToHumanException extends ConflictException {
  constructor(issueId: string) {
    super(`Issue is assigned to a person: ${issueId}; nudge and redispatch only start agent runs`, {
      code: 'IssueAssignedToHuman',
      issueId,
    });
  }
}

export class AssignmentTargetUnresolvedException extends DomainException {
  constructor(message: string, details: Record<string, unknown> = {}) {
    super('ASSIGNMENT_TARGET_UNRESOLVED', message, details, 422);
  }
}

export class IssueClientKeyDuplicateException extends ConflictException {
  constructor(boardId: string, clientKey: string) {
    super(
      `An issue with clientKey "${clientKey}" already exists on board ${boardId}; reuse the existing issue instead of creating a duplicate`,
      { boardId, clientKey },
    );
  }
}
