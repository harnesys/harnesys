import type { ContentDownload, ContentReadResult } from '../../domain/content/org-content.port.ts';
import type { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { proxyWorkerJson } from './worker-content-proxy.ts';

export interface ContentPaths {
  sourcePath: string;
  worktreePath?: string;
}

export function pathFields(paths: ContentPaths): { sourcePath: string; worktreePath?: string } {
  return {
    sourcePath: paths.sourcePath,
    ...(paths.worktreePath !== undefined ? { worktreePath: paths.worktreePath } : {}),
  };
}

interface ProxyPathRequest {
  proxy: FleetContentProxyPort;
  orgId: string;
  hostId: string;
  sourceId: string;
  relPath: string;
  paths: ContentPaths;
  worktreeId?: string;
}

export function proxyRead({
  proxy,
  orgId,
  hostId,
  sourceId,
  relPath,
  paths,
  worktreeId,
}: ProxyPathRequest): Promise<ContentReadResult> {
  return proxyWorkerJson<{
    bytesBase64: string;
    etag: string;
    size: number;
    mtime: string;
  }>(proxy, orgId, hostId, {
    op: 'read',
    sourceId,
    relPath,
    ...pathFields(paths),
    ...(worktreeId !== undefined ? { worktreeId } : {}),
  }).then((body) => ({
    bytes: Uint8Array.from(Buffer.from(body.bytesBase64, 'base64')),
    etag: body.etag,
    size: body.size,
    mtime: body.mtime,
  }));
}

export function proxyDownload({
  proxy,
  orgId,
  hostId,
  sourceId,
  relPath,
  paths,
  worktreeId,
}: ProxyPathRequest): Promise<ContentDownload> {
  return proxyWorkerJson<{ name: string; bytesBase64: string }>(proxy, orgId, hostId, {
    op: 'download',
    sourceId,
    relPath,
    ...pathFields(paths),
    ...(worktreeId !== undefined ? { worktreeId } : {}),
  }).then((body) => ({
    name: body.name,
    bytes: Uint8Array.from(Buffer.from(body.bytesBase64, 'base64')),
  }));
}
