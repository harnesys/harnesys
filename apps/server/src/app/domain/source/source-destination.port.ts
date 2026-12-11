export interface DefaultSourcePathInput {
  orgId: string;
  hostId: string;
  folderName: string;
}

export interface ValidateSourcePathInput {
  orgId: string;
  hostId: string;
  path: string;
  mustExist?: boolean;
  allowWorkspaceTarget?: boolean;
}

export interface SourceDestinationPathInput {
  orgId: string;
  hostId: string;
  path: string;
}

export type SourceDestinationEntryKind = 'file' | 'directory' | 'symlink' | 'other' | 'missing';

export interface SourceDestinationStat {
  exists: boolean;
  kind: SourceDestinationEntryKind;
  empty: boolean;
}

export abstract class SourceDestinationPort {
  abstract defaultPath(input: DefaultSourcePathInput): Promise<string>;
  abstract validate(input: ValidateSourcePathInput): Promise<string>;
  abstract ensureParent(input: SourceDestinationPathInput): Promise<void>;
  abstract stat(input: SourceDestinationPathInput): Promise<SourceDestinationStat>;
}
