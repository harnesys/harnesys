import { posix } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { ProxyRequest } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { HostBrowsePort } from '../../domain/content/host-browse.port.ts';
import {
  type HostDirectoryEntry,
  type HostDirectoryListing,
  requireHostDirOrg,
} from '../../domain/content/host-directory.ts';
import { WORKER_CONTENT_PATH } from '../../domain/content/worker-content.protocol.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { type SftpEntry, SftpError, SftpPort } from '../../domain/host/sftp.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';

export interface BrowseHostDirsInput {
  orgId?: string;
  hostId?: string;
  connectionId?: string;
  path?: string;
}

@Injectable()
export class BrowseHostDirsUseCase {
  constructor(
    private readonly machineConfig: MachineConfigPort,
    private readonly nodes: NodeRepository,
    private readonly hub: FleetHubPort,
    private readonly proxy: FleetContentProxyPort,
    private readonly hostBrowse: HostBrowsePort,
    private readonly sftp: SftpPort,
  ) {}

  async execute(input: BrowseHostDirsInput): Promise<HostDirectoryListing> {
    if (input.connectionId) {
      return this.browseSsh(requireHostDirOrg(input.orgId), input.connectionId, input.path);
    }
    const localHostId = this.machineConfig.get().id;
    const hostId = input.hostId?.trim() || localHostId;
    if (hostId === localHostId) {
      return this.hostBrowse.listHostDirectories(input.path);
    }
    return this.browseRemote(requireHostDirOrg(input.orgId), hostId, input.path);
  }

  private async browseSsh(
    orgId: string,
    connectionId: string,
    path: string | undefined,
  ): Promise<HostDirectoryListing> {
    try {
      const session = await this.sftp.open(orgId, connectionId);
      const requested = path?.trim() ?? '';
      const root =
        requested.length === 0
          ? await session.realpath('.')
          : await session.realpath(assertAbsoluteRemotePath(requested));
      const entries = (await session.readdir(root))
        .filter(isNavigableEntry)
        .map((entry) => toDirectoryEntry(root, entry))
        .sort(compareEntries);
      const parent = posix.dirname(root);
      return { path: root, parent: parent === root ? null : parent, entries };
    } catch (error) {
      if (error instanceof SourcePathInvalidException) {
        throw error;
      }
      if (error instanceof SftpError) {
        throw new SourcePathInvalidException(error.message);
      }
      const cause = error instanceof Error ? error.message : String(error);
      throw new SourcePathInvalidException(`remote directory is unavailable: ${cause}`);
    }
  }

  private async browseRemote(
    orgId: string,
    hostId: string,
    path: string | undefined,
  ): Promise<HostDirectoryListing> {
    const node = await this.nodes.findById(orgId, hostId);
    if (node?.role !== 'worker') {
      throw new SourcePathInvalidException(`unknown worker host: ${hostId}`);
    }
    if (!this.hub.hasPeer(orgId, hostId)) {
      throw new HostOfflineException(hostId);
    }
    const request: ProxyRequest = {
      method: 'POST',
      path: WORKER_CONTENT_PATH,
      body: JSON.stringify({
        op: 'list-dirs',
        absolutePath: path?.trim() ?? '',
      }),
      contentType: 'application/json',
    };
    const response = await this.proxy.requestProxy(orgId, hostId, request);
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!response.ok) {
      const message =
        parsed &&
        typeof parsed === 'object' &&
        'message' in parsed &&
        typeof (parsed as { message: unknown }).message === 'string'
          ? (parsed as { message: string }).message
          : `remote directory browse failed (${response.status})`;
      throw new SourcePathInvalidException(message);
    }
    if (!isHostDirectoryListing(parsed)) {
      throw new SourcePathInvalidException('remote directory browse returned invalid payload');
    }
    return parsed;
  }
}

function assertAbsoluteRemotePath(path: string): string {
  if (!path.startsWith('/') || path.split('/').includes('..')) {
    throw new SourcePathInvalidException(`path must be an absolute posix path: ${path}`);
  }
  return path;
}

function isNavigableEntry(entry: SftpEntry): boolean {
  return entry.kind === 'directory' || entry.kind === 'file';
}

function toDirectoryEntry(root: string, entry: SftpEntry): HostDirectoryEntry {
  return {
    name: entry.name,
    path: posix.join(root, entry.name),
    kind: entry.kind === 'directory' ? 'dir' : 'file',
  };
}

function compareEntries(a: HostDirectoryEntry, b: HostDirectoryEntry): number {
  if (a.kind !== b.kind) {
    return a.kind === 'dir' ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

function isHostDirectoryListing(value: unknown): value is HostDirectoryListing {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.path !== 'string') {
    return false;
  }
  if (!(row.parent === null || typeof row.parent === 'string')) {
    return false;
  }
  if (!Array.isArray(row.entries)) {
    return false;
  }
  return row.entries.every((entry) => {
    if (!entry || typeof entry !== 'object') {
      return false;
    }
    const item = entry as Record<string, unknown>;
    return typeof item.name === 'string' && typeof item.path === 'string';
  });
}
