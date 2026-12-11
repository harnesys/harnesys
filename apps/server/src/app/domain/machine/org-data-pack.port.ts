export interface OrgDataPackInput {
  orgId: string;
  includeSourceIds: ReadonlySet<string>;
}

export interface OrgBackupSourceWorktreeEntry {
  id: string;
  path: string;
}

export interface OrgBackupSourceEntry {
  sourceId: string;
  hostId: string;
  name: string;
  path: string;
  kind: 'git' | 'folder' | 'cloud';
  include: true;
  worktrees: OrgBackupSourceWorktreeEntry[];
}

export interface OrgDataPackResult {
  sources: OrgBackupSourceEntry[];
}

export abstract class OrgDataPackPort {
  abstract pack(input: OrgDataPackInput, outPath: string): Promise<OrgDataPackResult | null>;
  abstract unpack(
    orgId: string,
    archivePath: string,
    sources: OrgBackupSourceEntry[],
    originDataDir: string,
    originHostId: string,
    externalRemap?: ReadonlyMap<string, string>,
  ): Promise<void>;
}
