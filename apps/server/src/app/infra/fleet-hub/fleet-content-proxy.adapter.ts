import { HttpException, Injectable } from '@harnesys/brix';
import { type ProxyRequest, ProxyRequestSchema } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import {
  isWorkerContentPath,
  PROXY_CONTENT_TIMEOUT_MS,
} from '../../domain/content/worker-content.protocol.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';

@Injectable()
export class FleetContentProxyAdapter extends FleetContentProxyPort {
  constructor(private readonly hub: FleetHubPort) {
    super();
  }

  async requestProxy(orgId: string, nodeId: string, request: ProxyRequest): Promise<Response> {
    const validRequest = parseProxyRequest(request);
    if (!isWorkerContentPath(validRequest.path) && !isAllowlistedContentApi(validRequest.path)) {
      throw new HttpException(403, 'PROXY_PATH_DENIED', 'proxy path is not allowlisted');
    }
    if (!this.hub.hasPeer(orgId, nodeId)) {
      throw new HostOfflineException(nodeId);
    }
    try {
      const result = await this.hub.requestHttpProxy(
        orgId,
        nodeId,
        {
          method: validRequest.method,
          path: validRequest.path,
          body: validRequest.body ?? null,
          contentType: validRequest.contentType ?? null,
        },
        PROXY_CONTENT_TIMEOUT_MS,
      );
      return buildProxyResponse(nodeId, result);
    } catch (err) {
      throw mapProxyError(nodeId, err);
    }
  }
}

function parseProxyRequest(request: ProxyRequest): ProxyRequest {
  const parsed = ProxyRequestSchema.safeParse(request);
  if (!parsed.success) {
    throw new HttpException(400, 'VALIDATION_ERROR', 'invalid proxy request');
  }
  return parsed.data;
}

function buildProxyResponse(
  nodeId: string,
  result: {
    status: number;
    body: string;
    contentType: string | null;
    headers?: Record<string, string> | null;
  },
): Response {
  const bytes = Buffer.from(result.body, 'base64');
  const headers = new Headers();
  headers.set('x-relayed-for', nodeId);
  if (result.contentType) {
    headers.set('Content-Type', result.contentType);
  }
  for (const [name, value] of Object.entries(result.headers ?? {})) {
    headers.set(name, value);
  }
  return new Response(bytes, { status: result.status, headers });
}

function mapProxyError(nodeId: string, err: unknown): Error {
  const message = err instanceof Error ? err.message : 'proxy_failed';
  if (message === 'proxy_offline') {
    return new HostOfflineException(nodeId);
  }
  if (message === 'proxy_timeout') {
    return new HttpException(504, 'PROXY_TIMEOUT', `content proxy timed out for ${nodeId}`);
  }
  return new HttpException(502, 'PROXY_FAILED', message);
}

export function isAllowlistedContentApi(path: string): boolean {
  const pathname = path.includes('?') ? path.slice(0, path.indexOf('?')) : path;
  if (pathname.includes('..') || pathname.includes('\0') || pathname.includes('\\')) {
    return false;
  }
  return (
    /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/content\/(tree|read|write|mkdir|remove|stat)$/.test(
      pathname,
    ) || /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/worktrees$/.test(pathname)
  );
}
