export abstract class OrgTransactionPort {
  abstract runInTransaction<T>(
    orgId: string,
    work: () => T | Promise<T>,
    label?: string,
  ): Promise<T>;
  abstract afterCommit(orgId: string, work: () => void | Promise<void>): void;
}
