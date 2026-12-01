export abstract class OrgTransactionPort {
  abstract runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T>;
}
