export interface SourcePathOwner {
  hostId: string;
  pathKey: string;
  orgId: string;
  sourceId: string;
}

export abstract class SourcePathOwnerPort {
  abstract claim(pathKey: string, orgId: string, sourceId: string, hostId: string): Promise<void>;
  abstract release(pathKey: string, hostId: string): Promise<void>;
  abstract releaseByOrg(orgId: string): Promise<void>;
  abstract findOwner(pathKey: string, hostId: string): Promise<SourcePathOwner | null>;
}
