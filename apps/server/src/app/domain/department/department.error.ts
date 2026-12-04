import { DomainException, EntityNotFoundException } from '@harnesys/brix';

export class DepartmentNotFoundException extends EntityNotFoundException {
  constructor(departmentId: string) {
    super(`Department not found: ${departmentId}`, { departmentId });
  }
}

export class DepartmentValidationException extends DomainException {
  constructor(message: string, details?: unknown) {
    super('VALIDATION_ERROR', message, details, 400);
  }
}

export class DepartmentConflictException extends DomainException {
  constructor(message: string) {
    super('CONFLICT', message, undefined, 409);
  }
}

export class DepartmentCycleException extends DomainException {
  constructor(departmentId: string, parentId: string) {
    super(
      'DEPARTMENT_CYCLE',
      `Department ${departmentId} cannot move under ${parentId}: the parent chain would form a cycle`,
      { departmentId, parentId },
      422,
    );
  }
}

export class DepartmentDepthExceededException extends DomainException {
  constructor(departmentId: string, parentId: string, maxDepth: number) {
    super(
      'DEPARTMENT_DEPTH_EXCEEDED',
      `Department ${departmentId} cannot move under ${parentId}: unit depth would exceed ${maxDepth}`,
      { departmentId, parentId, maxDepth },
      422,
    );
  }
}

export class DepartmentHasChildrenException extends DomainException {
  constructor(departmentId: string, childCount: number) {
    super(
      'DEPARTMENT_HAS_CHILDREN',
      `Department ${departmentId} still has ${childCount} child unit(s); move or delete them first`,
      { departmentId, childCount },
      409,
    );
  }
}

export class DepartmentLeaderlessException extends DomainException {
  constructor(departmentId: string) {
    super(
      'DEPARTMENT_LEADERLESS',
      `Department ${departmentId} has no lead; set a lead before relying on unit authority`,
      { departmentId },
      409,
    );
  }
}

export class DepartmentMembershipValidationException extends DomainException {
  constructor(message: string, details?: unknown) {
    super('DEPARTMENT_MEMBERSHIP_INVALID', message, details, 422);
  }
}

export class DepartmentMembershipConflictException extends DomainException {
  constructor(message = 'department membership changed concurrently; retry') {
    super('DEPARTMENT_MEMBERSHIP_CONFLICT', message, undefined, 409);
  }
}
