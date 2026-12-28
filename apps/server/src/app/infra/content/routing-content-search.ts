import type { ContentReplaceSourceResult, ContentSearchSourceResult } from '@harnesys/contracts';
import type {
  ContentReplaceRequest,
  ContentSearchOptions,
} from '../../domain/content/org-content.port.ts';
import type { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { type ContentPaths, pathFields } from './routing-content-read.ts';
import { proxyWorkerJson } from './worker-content-proxy.ts';

export interface ProxySearchInput {
  proxy: FleetContentProxyPort;
  orgId: string;
  hostId: string;
  sourceId: string;
  query: string;
  options: ContentSearchOptions;
  paths: ContentPaths;
  worktreeId?: string;
}

export interface ProxyReplaceInput {
  proxy: FleetContentProxyPort;
  orgId: string;
  hostId: string;
  sourceId: string;
  request: ContentReplaceRequest;
  paths: ContentPaths;
  worktreeId?: string;
}

export function proxySearch(input: ProxySearchInput): Promise<ContentSearchSourceResult> {
  const { proxy, orgId, hostId, sourceId, query, options, paths, worktreeId } = input;
  return proxyWorkerJson<ContentSearchSourceResult>(proxy, orgId, hostId, {
    op: 'search',
    sourceId,
    relPath: options.dir ?? '',
    query,
    caseSensitive: options.caseSensitive,
    wholeWord: options.wholeWord,
    regex: options.regex,
    mask: options.mask.join(','),
    limit: options.limit,
    ...pathFields(paths),
    ...(worktreeId !== undefined ? { worktreeId } : {}),
  });
}

export function proxyReplace(input: ProxyReplaceInput): Promise<ContentReplaceSourceResult> {
  const { proxy, orgId, hostId, sourceId, request, paths, worktreeId } = input;
  const options = request.options;
  return proxyWorkerJson<ContentReplaceSourceResult>(proxy, orgId, hostId, {
    op: 'replace',
    sourceId,
    relPath: options.dir ?? '',
    query: request.query,
    replacement: request.replacement,
    caseSensitive: options.caseSensitive,
    wholeWord: options.wholeWord,
    regex: options.regex,
    mask: options.mask.join(','),
    dryRun: options.dryRun,
    ...(options.targets ? { targets: options.targets } : {}),
    ...pathFields(paths),
    ...(worktreeId !== undefined ? { worktreeId } : {}),
  });
}
