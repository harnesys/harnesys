export abstract class OrgTransactionPort {
  abstract runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T>;
  abstract afterCommit(orgId: string, work: () => void | Promise<void>): void;
}
