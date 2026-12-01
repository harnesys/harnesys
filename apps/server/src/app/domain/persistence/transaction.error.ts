import { DomainException } from '@harnesys/brix';

export class CrossOrgTransactionException extends DomainException {
  constructor(activeOrgId: string, requestedOrgId: string) {
    super(
      'CROSS_ORG_TRANSACTION',
      `Transaction holds org ${activeOrgId} and cannot serve org ${requestedOrgId}`,
      { activeOrgId, requestedOrgId },
      409,
    );
  }
}

export class ConcurrentOrgTransactionException extends DomainException {
  constructor(orgId: string) {
    super(
      'ORG_TRANSACTION_IN_PROGRESS',
      `Another unit of work holds org ${orgId}; retry when it finishes`,
      { orgId },
      409,
    );
  }
}

export class TransactionHandleExpiredException extends DomainException {
  constructor(orgId: string) {
    super(
      'TRANSACTION_HANDLE_EXPIRED',
      `Transaction handle for org ${orgId} is no longer active`,
      { orgId },
      500,
    );
  }
}

export class AsyncTransactionUnsupportedException extends DomainException {
  constructor(orgId: string) {
    super(
      'ASYNC_TRANSACTION_UNSUPPORTED',
      `Transaction body for org ${orgId} must not await in P1`,
      { orgId },
      500,
    );
  }
}

export class MissingTransactionOrgException extends DomainException {
  constructor(useCase: string) {
    super(
      'MISSING_TRANSACTION_ORG',
      `Transactional method ${useCase} has no org id on its first argument`,
      { useCase },
      500,
    );
  }
}

export class MissingTransactionPortException extends DomainException {
  constructor() {
    super(
      'MISSING_TRANSACTION_PORT',
      'Org transaction port is not bound; call bindOrgTransactions at composition',
      undefined,
      500,
    );
  }
}

export class TransactionPortReboundException extends DomainException {
  constructor() {
    super(
      'TRANSACTION_PORT_REBOUND',
      'Org transaction port is already bound to another instance',
      undefined,
      500,
    );
  }
}
