import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { OrgTransactionPort } from './org-transaction.port.ts';
import {
  MissingTransactionOrgException,
  TransactionPortReboundException,
} from './transaction.error.ts';
import {
  bindOrgTransactions,
  createTransactionScope,
  currentTransactionScope,
  runInTransactionScope,
  unbindOrgTransactions,
} from './transaction-context.ts';
import { exit, Transactional } from './transactional.decorator.ts';

class RecordingTransactionPort extends OrgTransactionPort {
  readonly calls: string[] = [];

  override async runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    this.calls.push(orgId);
    return work();
  }

  override afterCommit(_orgId: string, work: () => void): void {
    work();
  }
}

class OrgScopedUseCase {
  @Transactional()
  run(input: { orgId: string }): string {
    return input.orgId;
  }
}

class AnonymousUseCase {
  @Transactional()
  run(): string {
    return 'ran';
  }
}

class EmptyOrgResolverUseCase {
  @Transactional({ orgId: () => '' })
  run(): string {
    return 'ran';
  }
}

const undefinedOrgId = (): string | undefined => undefined;

class UndefinedOrgResolverUseCase {
  @Transactional({ orgId: undefinedOrgId })
  run(): string {
    return 'ran';
  }
}

function captureError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectMissingOrg(error: unknown, useCase: string): void {
  expect(error).toBeInstanceOf(MissingTransactionOrgException);
  if (error instanceof MissingTransactionOrgException) {
    expect(error.errorCode).toBe('MISSING_TRANSACTION_ORG');
    expect(error.status).toBe(500);
    expect(error.message).toContain(useCase);
  }
}

describe('Transactional', () => {
  const port = new RecordingTransactionPort();

  beforeAll(() => {
    bindOrgTransactions(port);
  });

  afterAll(() => {
    unbindOrgTransactions();
  });

  beforeEach(() => {
    port.calls.length = 0;
  });

  test('resolves the org from args[0] and returns the port value', async () => {
    const result = await new OrgScopedUseCase().run({ orgId: 'org-1' });

    expect(result).toBe('org-1');
    expect(port.calls).toEqual(['org-1']);
  });

  test('rejects with MISSING_TRANSACTION_ORG when args[0] has no org id', () => {
    const error = captureError(() => new AnonymousUseCase().run());

    expectMissingOrg(error, 'AnonymousUseCase.run');
    expect(port.calls).toHaveLength(0);
  });

  test('rejects with MISSING_TRANSACTION_ORG when a custom resolver returns empty', () => {
    const error = captureError(() => new EmptyOrgResolverUseCase().run());

    expectMissingOrg(error, 'EmptyOrgResolverUseCase.run');
    expect(port.calls).toHaveLength(0);
  });

  test('rejects with MISSING_TRANSACTION_ORG when a custom resolver returns undefined', () => {
    const error = captureError(() => new UndefinedOrgResolverUseCase().run());

    expectMissingOrg(error, 'UndefinedOrgResolverUseCase.run');
    expect(port.calls).toHaveLength(0);
  });

  test('binds the same port twice and rejects a different one', () => {
    expect(() => bindOrgTransactions(port)).not.toThrow();
    const error = captureError(() => bindOrgTransactions(new RecordingTransactionPort()));

    expect(error).toBeInstanceOf(TransactionPortReboundException);
    if (error instanceof TransactionPortReboundException) {
      expect(error.errorCode).toBe('TRANSACTION_PORT_REBOUND');
      expect(error.status).toBe(500);
    }
  });
});

describe('exit', () => {
  test('runs the callback without the ambient transaction scope', () => {
    const scope = createTransactionScope('org-1');

    const inside = runInTransactionScope(scope, () => currentTransactionScope()?.orgId);
    const outside = runInTransactionScope(scope, () => exit(() => currentTransactionScope()));

    expect(inside).toBe('org-1');
    expect(outside).toBeUndefined();
  });
});
