import type { ContentStat, ContentTreeResult } from '@harnesys/contracts';
import { ContentHostNotLocalException } from '../../domain/content/content.error.ts';
import type { ContentWriteResult, OrgContentPort } from '../../domain/content/org-content.port.ts';
import type {
  WorkerContentOp,
  WorkerContentRequest,
} from '../../domain/content/worker-content.protocol.ts';
import type { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { type ContentPaths, pathFields, proxyDownload, proxyRead } from './routing-content-read.ts';

export type { ContentPaths } from './routing-content-read.ts';

import { proxyReplace, proxySearch } from './routing-content-search.ts';
import { proxyWorkerJson } from './worker-content-proxy.ts';

function pathOp(
  op: WorkerContentOp,
  sourceId: string,
  relPath: string,
  paths: ContentPaths,
  worktreeId?: string,
): WorkerContentRequest {
  return {
    op,
    sourceId,
    relPath,
    ...pathFields(paths),
    ...(worktreeId !== undefined ? { worktreeId } : {}),
  };
}

function pairOp(
  op: WorkerContentOp,
  sourceId: string,
  fromRel: string,
  toRel: string,
  paths: ContentPaths,
  worktreeId?: string,
): WorkerContentRequest {
  return {
    op,
    sourceId,
    relPath: fromRel,
    relPathTo: toRel,
    ...pathFields(paths),
    ...(worktreeId !== undefined ? { worktreeId } : {}),
  };
}

export function fleetContentPort(
  proxy: FleetContentProxyPort,
  hostId: string,
  resolvePaths: (worktreeId: string | undefined) => Promise<ContentPaths>,
): OrgContentPort {
  return {
    listTree: async (_orgId, sourceId, relPath, worktreeId, options) => {
      const paths = await resolvePaths(worktreeId);
      return await proxyWorkerJson<ContentTreeResult>(proxy, hostId, {
        op: 'tree',
        sourceId,
        relPath,
        ...pathFields(paths),
        ...(worktreeId !== undefined ? { worktreeId } : {}),
        ...(options?.includeIgnored === true ? { includeIgnored: true } : {}),
        ...(options?.depth !== undefined ? { depth: options.depth } : {}),
      });
    },
    read: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      return await proxyRead({ proxy, hostId, sourceId, relPath, paths, worktreeId });
    },
    write: async (_orgId, sourceId, relPath, bytes, options) => {
      const paths = await resolvePaths(options?.worktreeId);
      return await proxyWorkerJson<ContentWriteResult>(proxy, hostId, {
        op: 'write',
        sourceId,
        relPath,
        bytesBase64: Buffer.from(bytes).toString('base64'),
        ifMatch: options?.ifMatch ?? null,
        ...(options?.createOnly === true ? { createOnly: true } : {}),
        ...pathFields(paths),
        ...(options?.worktreeId !== undefined ? { worktreeId: options.worktreeId } : {}),
      });
    },
    mkdir: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      await proxyWorkerJson(proxy, hostId, pathOp('mkdir', sourceId, relPath, paths, worktreeId));
    },
    remove: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      await proxyWorkerJson(proxy, hostId, pathOp('remove', sourceId, relPath, paths, worktreeId));
    },
    move: async (_orgId, sourceId, fromRel, toRel, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      await proxyWorkerJson(
        proxy,
        hostId,
        pairOp('move', sourceId, fromRel, toRel, paths, worktreeId),
      );
    },
    copy: async (_orgId, sourceId, fromRel, toRel, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      await proxyWorkerJson(
        proxy,
        hostId,
        pairOp('copy', sourceId, fromRel, toRel, paths, worktreeId),
      );
    },
    importPaths: () => Promise.reject(new ContentHostNotLocalException(hostId)),
    stat: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      return await proxyWorkerJson<ContentStat>(
        proxy,
        hostId,
        pathOp('stat', sourceId, relPath, paths, worktreeId),
      );
    },
    duplicate: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      return await proxyWorkerJson<ContentStat>(
        proxy,
        hostId,
        pathOp('duplicate', sourceId, relPath, paths, worktreeId),
      );
    },
    reveal: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      await proxyWorkerJson(proxy, hostId, pathOp('reveal', sourceId, relPath, paths, worktreeId));
    },
    download: async (_orgId, sourceId, relPath, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      return await proxyDownload({ proxy, hostId, sourceId, relPath, paths, worktreeId });
    },
    search: async (_orgId, sourceId, query, options, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      return await proxySearch({
        proxy,
        hostId,
        sourceId,
        query,
        options,
        paths,
        ...(worktreeId !== undefined ? { worktreeId } : {}),
      });
    },
    replace: async (_orgId, sourceId, request, worktreeId) => {
      const paths = await resolvePaths(worktreeId);
      return await proxyReplace({
        proxy,
        hostId,
        sourceId,
        request,
        paths,
        ...(worktreeId !== undefined ? { worktreeId } : {}),
      });
    },
  };
}
