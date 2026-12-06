import { apiJson } from './client';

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

export interface BrowseDirsInput {
  path?: string;
  hostId?: string;
  connectionId?: string;
}

export interface CreateDirInput {
  path: string;
  hostId?: string;
  connectionId?: string;
}

export interface HostDirCreated {
  absolutePath: string;
}

export function browseDirs(
  orgId: string,
  input: BrowseDirsInput = {},
): Promise<HostDirectoryListing> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/browse-dirs`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createDir(orgId: string, input: CreateDirInput): Promise<HostDirCreated> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/create-dir`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function browseHostDirs(path?: string): Promise<HostDirectoryListing> {
  return apiJson('/api/host/browse-dirs', {
    method: 'POST',
    body: JSON.stringify(path === undefined ? {} : { path }),
  });
}

export function createHostDir(path: string): Promise<HostDirCreated> {
  return apiJson('/api/host/create-dir', {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}
