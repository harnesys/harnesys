import { schemaValueIssues } from '@harnesys/sdk';
import { AddonException } from '../../domain/addons/errors.ts';

const SENSITIVE_REQUEST_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-harnesys-ticket',
  'x-refresh-token',
  'proxy-authorization',
]);

/**
 * Copies request headers for an add-on route call, dropping host credentials
 * and session tokens.
 */
export function addonRequestHeaders(headers: Headers): Record<string, string> {
  return Object.fromEntries(
    [...headers.entries()].filter(([name]) => !SENSITIVE_REQUEST_HEADERS.has(name.toLowerCase())),
  );
}

export interface AddonRouteCallResult {
  status: number;
  headers?: Record<string, string> | undefined;
  body?: unknown;
}

export interface ReadAddonRouteBodyResult {
  value?: unknown;
  raw?: string;
}

const METHODS_REQUIRING_SCHEMA_CHECK = new Set(['POST', 'PUT', 'PATCH']);

function bodyTooLargeError(bodyLimitKb: number): AddonException {
  return new AddonException('invalid_params', 413, `Request body exceeds ${bodyLimitKb} KiB`);
}

async function readBoundedBodyBytes(
  body: ReadableStream<Uint8Array>,
  bodyLimitKb: number,
): Promise<Uint8Array> {
  const maxBytes = bodyLimitKb * 1024;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw bodyTooLargeError(bodyLimitKb);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Streams a request body while enforcing `bodyLimitKb` incrementally so chunked
 * bodies work (even without Content-Length) and oversized payloads fail early
 * with 413 without buffering unbounded memory.
 */
export async function readAddonRouteBody(
  request: Request,
  bodyLimitKb: number,
): Promise<ReadAddonRouteBodyResult> {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || request.body === null) {
    return {};
  }
  const declaredHeader = request.headers.get('content-length');
  if (declaredHeader !== null) {
    const declared = Number(declaredHeader);
    if (Number.isFinite(declared) && declared > bodyLimitKb * 1024) {
      throw bodyTooLargeError(bodyLimitKb);
    }
  }
  const merged = await readBoundedBodyBytes(request.body, bodyLimitKb);
  if (merged.byteLength === 0) {
    return {};
  }
  const raw = new TextDecoder().decode(merged);
  if (raw.length === 0) {
    return {};
  }
  try {
    return { value: JSON.parse(raw), raw };
  } catch {
    return { value: raw, raw };
  }
}

export function assertAddonRouteRequestSchema(
  method: string,
  body: unknown,
  requestSchema: Record<string, unknown> | undefined,
): void {
  if (requestSchema === undefined) {
    return;
  }
  if (body === undefined && !METHODS_REQUIRING_SCHEMA_CHECK.has(method.toUpperCase())) {
    return;
  }
  const issues = schemaValueIssues(body, requestSchema);
  if (issues.length > 0) {
    throw new AddonException(
      'invalid_params',
      400,
      `Request body does not match the route schema: ${issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join('; ')}`,
    );
  }
}

/**
 * Maps an add-on route call result to an HTTP Response.
 * String bodies pass through raw with the add-on-provided Content-Type
 * (HTML viewer documents); objects stay JSON.
 */
export function routeResponse(result: AddonRouteCallResult): Response {
  if (typeof result.body === 'string') {
    return new Response(result.body, {
      status: result.status,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(result.headers ?? {}) },
    });
  }
  return new Response(JSON.stringify(result.body ?? {}), {
    status: result.status,
    headers: { 'Content-Type': 'application/json', ...(result.headers ?? {}) },
  });
}
