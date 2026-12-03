export abstract class OrgDbPort {
  abstract bootstrap(orgId: string, name: string): Promise<void>;
  abstract bootstrapForImport(orgId: string, name: string): Promise<void>;
  abstract rename(orgId: string, name: string): Promise<void>;
  abstract remove(orgId: string): Promise<void>;
  abstract exists(orgId: string): Promise<boolean>;
  abstract snapshot(orgId: string, outPath: string): Promise<void>;
  abstract restore(orgId: string, artifactPath: string): Promise<void>;
  abstract teardown<T>(orgId: string, work: () => T | Promise<T>): Promise<T>;
}
