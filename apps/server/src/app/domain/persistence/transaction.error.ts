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
  constructor(orgId: string, holder?: string) {
    super(
      'ORG_TRANSACTION_IN_PROGRESS',
      `Another unit of work holds org ${orgId}${holder === undefined ? '' : ` (${holder})`}; retry when it finishes`,
      { orgId, ...(holder === undefined ? {} : { holder }) },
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

export class BareOrgWriteException extends DomainException {
  constructor(orgId: string) {
    super(
      'BARE_ORG_WRITE',
      `Write for org ${orgId} requires a unit of work; run it inside orgTransactions().runInTransaction`,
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
