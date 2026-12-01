import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { RunInTransactionOptions } from './org-transaction.port.ts';
import { OrgTransactionPort } from './org-transaction.port.ts';
import { MissingTransactionOrgException } from './transaction.error.ts';
import {
  bindOrgTransactions,
  createTransactionScope,
  currentTransactionScope,
  runInTransactionScope,
} from './transaction-context.ts';
import { exit, Transactional } from './transactional.decorator.ts';

interface TransactionCall {
  readonly orgId: string;
  readonly options: RunInTransactionOptions | undefined;
}

class RecordingTransactionPort extends OrgTransactionPort {
  readonly calls: TransactionCall[] = [];

  override async runInTransaction<T>(
    orgId: string,
    work: () => T,
    options?: RunInTransactionOptions,
  ): Promise<T> {
    this.calls.push({ orgId, options });
    return work();
  }
}

class OrgScopedUseCase {
  @Transactional({ isolation: 'serializable' })
  async run(input: { orgId: string }): Promise<string> {
    return input.orgId;
  }
}

class AnonymousUseCase {
  @Transactional()
  async run(): Promise<string> {
    return 'ran';
  }
}

async function captureError(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('Transactional', () => {
  let port: RecordingTransactionPort;

  beforeEach(() => {
    port = new RecordingTransactionPort();
    bindOrgTransactions(port);
  });

  afterEach(() => {
    bindOrgTransactions(new RecordingTransactionPort());
  });

  test('resolves the org from args[0] and forwards the isolation level', async () => {
    const result = await new OrgScopedUseCase().run({ orgId: 'org-1' });

    expect(result).toBe('org-1');
    expect(port.calls).toEqual([{ orgId: 'org-1', options: { isolation: 'serializable' } }]);
  });

  test('rejects with MISSING_TRANSACTION_ORG when args[0] has no org id', async () => {
    const error = await captureError(() => new AnonymousUseCase().run());

    expect(error).toBeInstanceOf(MissingTransactionOrgException);
    expect(port.calls).toHaveLength(0);
    if (error instanceof MissingTransactionOrgException) {
      expect(error.errorCode).toBe('MISSING_TRANSACTION_ORG');
      expect(error.status).toBe(500);
      expect(error.message).toContain('AnonymousUseCase.run');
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
