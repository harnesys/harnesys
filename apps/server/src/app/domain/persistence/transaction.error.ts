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

export class DatabaseBusyException extends DomainException {
  constructor(orgId: string) {
    super(
      'DATABASE_BUSY',
      `Database is busy for org ${orgId}; retry the operation`,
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

export class AsyncAccessorInsideTransactionException extends DomainException {
  constructor(orgId: string) {
    super(
      'ASYNC_ACCESSOR_INSIDE_TRANSACTION',
      `withOrgSqliteAsync for org ${orgId} must not run inside a transaction body`,
      { orgId },
      500,
    );
  }
}

export class AsyncWorkInsideAccessorException extends DomainException {
  constructor(orgId: string) {
    super(
      'ASYNC_WORK_INSIDE_ACCESSOR',
      `withOrgSqliteAsync for org ${orgId} accepts synchronous database work only`,
      { orgId },
      500,
    );
  }
}

export class TransactionInsideAccessorException extends DomainException {
  constructor(orgId: string) {
    super(
      'TRANSACTION_INSIDE_ACCESSOR',
      `Org ${orgId} is held by withOrgSqliteAsync; run transactions and async accessors outside its callback`,
      { orgId },
      500,
    );
  }
}

export class TransactionScopedWriteRequiredException extends DomainException {
  constructor(orgId: string) {
    super(
      'TRANSACTION_SCOPED_WRITE_REQUIRED',
      `Append for org ${orgId} inside a transaction must use the transaction-scoped writer`,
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
