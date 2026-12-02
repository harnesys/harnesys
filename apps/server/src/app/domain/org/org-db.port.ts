export abstract class OrgDbPort {
  abstract bootstrap(orgId: string, name: string): Promise<void>;
  abstract rename(orgId: string, name: string): Promise<void>;
  abstract remove(orgId: string): Promise<void>;
  abstract snapshot(orgId: string, outPath: string): void;
  abstract teardown<T>(orgId: string, work: () => T | Promise<T>): Promise<T>;
}
