import type { ContentStat, ContentTreeResult } from '@harnesys/contracts';
import { ContentHostNotLocalException } from '../../domain/content/content.error.ts';
import type { ContentWriteResult, OrgContentPort } from '../../domain/content/org-content.port.ts';
import type {
  WorkerContentOp,
  WorkerContentRequest,
} from '../../domain/content/worker-content.protocol.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { proxyDownload, proxyRead } from './routing-content-read.ts';
import { proxyReplace, proxySearch } from './routing-content-search.ts';
import { proxyWorkerJson } from './worker-content-proxy.ts';

function pathOp(
  op: WorkerContentOp,
  sourceId: string,
  relPath: string,
  worktreeId?: string,
): WorkerContentRequest {
  return { op, sourceId, relPath, ...(worktreeId ? { worktreeId } : {}) };
}

function pairOp(
  op: WorkerContentOp,
  sourceId: string,
  fromRel: string,
  toRel: string,
  worktreeId?: string,
): WorkerContentRequest {
  return {
    op,
    sourceId,
    relPath: fromRel,
    relPathTo: toRel,
    ...(worktreeId ? { worktreeId } : {}),
  };
}

export function fleetContentPort(proxy: FleetContentProxyPort, hostId: string): OrgContentPort {
  return {
    listTree: (_orgId, sourceId, relPath, worktreeId, options) =>
      proxyWorkerJson<ContentTreeResult>(proxy, hostId, {
        op: 'tree',
        sourceId,
        relPath,
        ...(worktreeId ? { worktreeId } : {}),
        ...(options?.includeIgnored === true ? { includeIgnored: true } : {}),
        ...(options?.depth !== undefined ? { depth: options.depth } : {}),
      }),
    read: (_orgId, sourceId, relPath, worktreeId) =>
      proxyRead(proxy, hostId, sourceId, relPath, worktreeId),
    write: (_orgId, sourceId, relPath, bytes, options) =>
      proxyWorkerJson<ContentWriteResult>(proxy, hostId, {
        op: 'write',
        sourceId,
        relPath,
        bytesBase64: Buffer.from(bytes).toString('base64'),
        ifMatch: options?.ifMatch ?? null,
        ...(options?.worktreeId ? { worktreeId: options.worktreeId } : {}),
      }),
    mkdir: (_orgId, sourceId, relPath, worktreeId) =>
      proxyWorkerJson(proxy, hostId, pathOp('mkdir', sourceId, relPath, worktreeId)).then(
        () => undefined,
      ),
    remove: (_orgId, sourceId, relPath, worktreeId) =>
      proxyWorkerJson(proxy, hostId, pathOp('remove', sourceId, relPath, worktreeId)).then(
        () => undefined,
      ),
    move: (_orgId, sourceId, fromRel, toRel, worktreeId) =>
      proxyWorkerJson(proxy, hostId, pairOp('move', sourceId, fromRel, toRel, worktreeId)).then(
        () => undefined,
      ),
    copy: (_orgId, sourceId, fromRel, toRel, worktreeId) =>
      proxyWorkerJson(proxy, hostId, pairOp('copy', sourceId, fromRel, toRel, worktreeId)).then(
        () => undefined,
      ),
    importPaths: () => Promise.reject(new ContentHostNotLocalException(hostId)),
    stat: (_orgId, sourceId, relPath, worktreeId) =>
      proxyWorkerJson<ContentStat>(proxy, hostId, pathOp('stat', sourceId, relPath, worktreeId)),
    duplicate: (_orgId, sourceId, relPath, worktreeId) =>
      proxyWorkerJson<ContentStat>(
        proxy,
        hostId,
        pathOp('duplicate', sourceId, relPath, worktreeId),
      ),
    reveal: (_orgId, sourceId, relPath, worktreeId) =>
      proxyWorkerJson(proxy, hostId, pathOp('reveal', sourceId, relPath, worktreeId)).then(
        () => undefined,
      ),
    download: (_orgId, sourceId, relPath, worktreeId) =>
      proxyDownload(proxy, hostId, sourceId, relPath, worktreeId),
    search: (_orgId, sourceId, query, options, worktreeId) =>
      proxySearch({
        proxy,
        hostId,
        sourceId,
        query,
        options,
        ...(worktreeId ? { worktreeId } : {}),
      }),
    replace: (_orgId, sourceId, request, worktreeId) =>
      proxyReplace({ proxy, hostId, sourceId, request, ...(worktreeId ? { worktreeId } : {}) }),
  };
}
