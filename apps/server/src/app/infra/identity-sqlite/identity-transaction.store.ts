import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IdentityDB } from '../persistence/schema/identity-db.ts';

export type IdentityExecutor = Kysely<IdentityDB> | Transaction<IdentityDB>;

interface ActiveIdentityTransaction {
  readonly trx: Transaction<IdentityDB>;
}

interface MutexGate {
  readonly promise: Promise<void>;
  readonly open: () => void;
}

interface IdentityMutexState {
  tail: Promise<void>;
  waiters: number;
}

const activeTransactions = new AsyncLocalStorage<ActiveIdentityTransaction>();
const identityMutexes = new Map<Kysely<IdentityDB>, IdentityMutexState>();

function createGate(): MutexGate {
  let open = (): void => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function acquireIdentityMutex(key: Kysely<IdentityDB>): Promise<() => void> {
  const state = identityMutexes.get(key) ?? { tail: Promise.resolve(), waiters: 0 };
  identityMutexes.set(key, state);
  state.waiters += 1;
  const previous = state.tail;
  const gate = createGate();
  state.tail = previous.then(
    () => gate.promise,
    () => gate.promise,
  );
  const release = (): void => {
    gate.open();
    state.waiters -= 1;
    if (state.waiters === 0 && identityMutexes.get(key) === state) {
      identityMutexes.delete(key);
    }
  };
  return previous.then(
    () => release,
    () => release,
  );
}

export async function withIdentityExecutor<T>(
  provider: IdentityPersistenceProvider,
  work: (executor: IdentityExecutor) => Promise<T>,
): Promise<T> {
  const active = activeTransactions.getStore();
  if (active !== undefined) {
    return work(active.trx);
  }
  const session = await provider.openIdentity();
  if (session.dialect === 'postgres') {
    return work(session.kysely);
  }
  const release = await acquireIdentityMutex(session.kysely);
  try {
    return await work(session.kysely);
  } finally {
    release();
  }
}

export async function runIdentityTransaction<T>(
  provider: IdentityPersistenceProvider,
  work: (trx: Transaction<IdentityDB>) => Promise<T>,
): Promise<T> {
  const active = activeTransactions.getStore();
  if (active !== undefined) {
    return work(active.trx);
  }
  const session = await provider.openIdentity();
  if (session.dialect === 'postgres') {
    return session.kysely
      .transaction()
      .execute((trx) => activeTransactions.run({ trx }, () => work(trx)));
  }
  const release = await acquireIdentityMutex(session.kysely);
  try {
    return await session.kysely
      .transaction()
      .execute((trx) => activeTransactions.run({ trx }, () => work(trx)));
  } finally {
    release();
  }
}

@Injectable()
export class IdentityTransactionStore extends IdentityTransactionPort {
  constructor(private readonly provider: IdentityPersistenceProvider) {
    super();
  }

  override run<T>(work: () => Promise<T>): Promise<T> {
    return runIdentityTransaction(this.provider, () => work());
  }
}
