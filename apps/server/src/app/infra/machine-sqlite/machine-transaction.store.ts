import { AsyncLocalStorage } from 'node:async_hooks';
import type { Kysely, Transaction } from 'kysely';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import type { MachineDB } from '../persistence/schema/machine-db.ts';

export type MachineExecutor = Kysely<MachineDB> | Transaction<MachineDB>;

interface ActiveMachineTransaction {
  readonly trx: Transaction<MachineDB>;
}

interface MutexGate {
  readonly promise: Promise<void>;
  readonly open: () => void;
}

interface MachineMutexState {
  tail: Promise<void>;
  waiters: number;
}

const activeTransactions = new AsyncLocalStorage<ActiveMachineTransaction>();
const machineMutexes = new Map<Kysely<MachineDB>, MachineMutexState>();

function createGate(): MutexGate {
  let open = (): void => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function acquireMachineMutex(key: Kysely<MachineDB>): Promise<() => void> {
  const state = machineMutexes.get(key) ?? { tail: Promise.resolve(), waiters: 0 };
  machineMutexes.set(key, state);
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
    if (state.waiters === 0 && machineMutexes.get(key) === state) {
      machineMutexes.delete(key);
    }
  };
  return previous.then(
    () => release,
    () => release,
  );
}

export async function withMachineExecutor<T>(
  provider: MachinePersistenceProvider,
  work: (executor: MachineExecutor) => Promise<T>,
): Promise<T> {
  const active = activeTransactions.getStore();
  if (active !== undefined) {
    return work(active.trx);
  }
  const session = await provider.openMachine();
  if (session.dialect === 'postgres') {
    return work(session.kysely);
  }
  const release = await acquireMachineMutex(session.kysely);
  try {
    return await work(session.kysely);
  } finally {
    release();
  }
}

export async function runMachineTransaction<T>(
  provider: MachinePersistenceProvider,
  work: (trx: Transaction<MachineDB>) => Promise<T>,
): Promise<T> {
  const active = activeTransactions.getStore();
  if (active !== undefined) {
    return work(active.trx);
  }
  const session = await provider.openMachine();
  if (session.dialect === 'postgres') {
    return session.kysely
      .transaction()
      .execute((trx) => activeTransactions.run({ trx }, () => work(trx)));
  }
  const release = await acquireMachineMutex(session.kysely);
  try {
    return await session.kysely
      .transaction()
      .execute((trx) => activeTransactions.run({ trx }, () => work(trx)));
  } finally {
    release();
  }
}
