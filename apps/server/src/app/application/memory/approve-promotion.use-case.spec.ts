import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mapToErrorResponse } from '@harnesys/brix';
import { MemoryConflictException } from '../../domain/agent/agent-memory.error.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { DatabaseBusyException } from '../../domain/persistence/transaction.error.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ApprovePromotionUseCase } from './approve-promotion.use-case.ts';

const ORG_ID = 'org-1';

class FailingTransactionPort extends OrgTransactionPort {
  failure: unknown = new Error('not configured');

  override async runInTransaction<T>(): Promise<T> {
    throw this.failure;
  }

  override afterCommit(): void {}
}

function busyError(): Error {
  return new DatabaseBusyException(ORG_ID);
}

function useCaseOf(): ApprovePromotionUseCase {
  return new ApprovePromotionUseCase({} as AgentPromotionStorePort, {} as AgentRegistryPort);
}

function captureThrown(work: () => Promise<unknown>): Promise<unknown> {
  return work().then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('ApprovePromotionUseCase transaction boundary', () => {
  const port = new FailingTransactionPort();

  beforeAll(() => {
    bindOrgTransactions(port);
  });

  afterAll(() => {
    unbindOrgTransactions();
  });

  test('a busy BEGIN maps to MemoryConflictException with the 409 contract', async () => {
    port.failure = busyError();
    const error = await captureThrown(() =>
      useCaseOf().execute({ orgId: ORG_ID, agentId: 'agent-1', promotionId: 'promotion-1' }),
    );

    expect(error).toBeInstanceOf(MemoryConflictException);
    if (error instanceof MemoryConflictException) {
      expect(error.errorCode).toBe('CONFLICT');
      expect(mapToErrorResponse(error, { path: '/memory/promotions' }).statusCode).toBe(409);
    }
  });

  test('a non-busy transaction error passes through unchanged', async () => {
    const failure = new Error('boom');
    port.failure = failure;
    const error = await captureThrown(() =>
      useCaseOf().execute({ orgId: ORG_ID, agentId: 'agent-1', promotionId: 'promotion-1' }),
    );

    expect(error).toBe(failure);
  });
});
