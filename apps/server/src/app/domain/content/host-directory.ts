import { SourcePathInvalidException } from '../source/source.error.ts';

export interface HostDirectoryEntry {
  name: string;
  path: string;
  kind: 'dir' | 'file';
}

export interface HostDirectoryListing {
  path: string;
  parent: string | null;
  entries: HostDirectoryEntry[];
}

export function requireHostDirOrg(orgId: string | undefined): string {
  if (orgId === undefined) {
    throw new SourcePathInvalidException(
      'an organization is required to browse or create folders on an SSH connection or a worker host',
    );
  }
  return orgId;
}
