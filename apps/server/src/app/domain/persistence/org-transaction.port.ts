export abstract class OrgTransactionPort {
  abstract runInTransaction<T>(orgId: string, work: () => T): T | Promise<T>;
}
