export type TransactionIsolation = 'read committed' | 'repeatable read' | 'serializable';

export interface RunInTransactionOptions {
  readonly isolation?: TransactionIsolation;
}

export abstract class OrgTransactionPort {
  abstract runInTransaction<T>(
    orgId: string,
    work: () => T,
    options?: RunInTransactionOptions,
  ): Promise<T>;
}
