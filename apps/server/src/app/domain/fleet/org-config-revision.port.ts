export abstract class OrgConfigRevisionPort {
  abstract get(orgId: string): Promise<{ revision: number; contentHash: string }>;
  abstract sync(orgId: string, contentHash: string): Promise<{ revision: number; bumped: boolean }>;
}
