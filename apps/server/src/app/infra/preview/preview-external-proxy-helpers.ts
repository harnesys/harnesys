import { PreviewExternalUrlException } from '../../domain/preview/preview.error.ts';
import { normalizeExternalTargetPath } from '../../domain/preview/preview-external-url.ts';
import { injectPreviewBridge } from './preview-bridge-response.ts';
import { previewErrorResponse } from './preview-error-page.ts';
import { type PreviewTheme, stripHopByHopHeaders } from './preview-request.ts';

const NULL_BODY_STATUSES = new Set([204, 205, 304]);
const PREVIEW_USER_AGENT = 'HarnesysPreview/1.0';
const FORWARDED_REQUEST_HEADERS = [
  'user-agent',
  'accept',
  'accept-language',
  'content-type',
  'range',
  'if-none-match',
  'if-modified-since',
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform',
  'sec-ch-ua-full-version-list',
  'sec-fetch-dest',
  'sec-fetch-mode',
  'sec-fetch-site',
  'sec-fetch-user',
  'upgrade-insecure-requests',
  'cache-control',
  'pragma',
  'priority',
];
const SENSITIVE_REQUEST_HEADERS = ['cookie', 'authorization'];

export interface BodySlot {
  current: ReadableStream<Uint8Array> | null;
  next: ReadableStream<Uint8Array> | null;
}

export function createBodySlot(request: Request): BodySlot {
  if (request.body === null || request.method === 'GET' || request.method === 'HEAD') {
    return { current: null, next: null };
  }
  const [current, next] = request.body.tee();
  return { current, next };
}

export function advanceBodySlot(slot: BodySlot, method: string): void {
  if (method === 'GET' || method === 'HEAD' || slot.next === null) {
    cancelBodySlot(slot);
    return;
  }
  const [current, next] = slot.next.tee();
  slot.current = current;
  slot.next = next;
}

export function cancelBodySlot(slot: BodySlot): void {
  cancelStream(slot.current);
  cancelStream(slot.next);
  slot.current = null;
  slot.next = null;
}

function cancelStream(stream: ReadableStream<Uint8Array> | null): void {
  if (stream !== null) {
    void stream.cancel().catch(() => {});
  }
}

export function buildExternalRequestHeaders(
  request: Request,
  target: URL,
  includeCredentials: boolean,
): Headers {
  const outgoing = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      outgoing.set(name, value);
    }
  }
  if (includeCredentials) {
    for (const name of SENSITIVE_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) {
        outgoing.set(name, value);
      }
    }
  }
  if (!outgoing.has('user-agent')) {
    outgoing.set('user-agent', PREVIEW_USER_AGENT);
  }
  outgoing.set('host', target.host);
  if (request.headers.has('origin') || (request.method !== 'GET' && request.method !== 'HEAD')) {
    outgoing.set('origin', target.origin);
  }
  const referer = request.headers.get('referer');
  if (referer !== null) {
    outgoing.set('referer', upstreamReferer(referer, target.origin));
  }
  return outgoing;
}

function upstreamReferer(referer: string, upstreamOrigin: string): string {
  try {
    const parsed = new URL(referer);
    return `${upstreamOrigin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `${upstreamOrigin}/`;
  }
}

export function buildFetchInit(
  method: string,
  headers: Headers,
  body: ReadableStream<Uint8Array> | null,
  signal: AbortSignal,
): RequestInit {
  const init: RequestInit & { duplex?: 'half' } = {
    method,
    headers,
    redirect: 'manual',
    signal,
  };
  if (method !== 'GET' && method !== 'HEAD' && body !== null) {
    init.body = body;
    init.duplex = 'half';
  }
  return init;
}

export async function buildFinalResponse(
  upstream: Response,
  method: string,
  previewOrigin: string,
  externalOrigin: string,
  target: URL,
): Promise<Response> {
  const headers = new Headers(upstream.headers);
  sanitizeResponseHeaders(headers, externalOrigin, previewOrigin, target);
  const sendBody = method !== 'HEAD' && !NULL_BODY_STATUSES.has(upstream.status);
  if (!sendBody && upstream.body !== null) {
    void upstream.body.cancel().catch(() => {});
  }
  if (NULL_BODY_STATUSES.has(upstream.status)) {
    headers.delete('content-length');
  }
  if (sendBody && upstream.body !== null && headers.has('content-encoding')) {
    headers.delete('content-encoding');
    headers.delete('content-length');
  }
  if (sendBody && upstream.body !== null && shouldInjectHtml(upstream.status, headers)) {
    const html = await upstream.text();
    const injected = injectPreviewBridge(html);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(injected, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  }
  return new Response(sendBody ? upstream.body : null, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export function sanitizeResponseHeaders(
  headers: Headers,
  externalOrigin: string,
  previewOrigin: string,
  baseUrl: URL,
): void {
  stripHopByHopHeaders(headers);
  headers.delete('x-frame-options');
  headers.delete('content-security-policy');
  headers.delete('content-security-policy-report-only');
  headers.set('referrer-policy', 'no-referrer');
  headers.set('cache-control', 'no-store');
  const location = headers.get('location');
  if (location !== null) {
    headers.set(
      'location',
      rewriteExternalLocation(location, externalOrigin, previewOrigin, baseUrl),
    );
  }
  const cookies = getSetCookies(headers);
  if (cookies.length > 0) {
    const insecurePreview = previewProtocol(previewOrigin) === 'http:';
    headers.delete('set-cookie');
    for (const cookie of cookies) {
      headers.append('set-cookie', rewriteCookie(cookie, insecurePreview));
    }
  }
}

function previewProtocol(previewOrigin: string): string {
  try {
    return new URL(previewOrigin).protocol;
  } catch {
    return 'https:';
  }
}

function rewriteExternalLocation(
  location: string,
  externalOrigin: string,
  previewOrigin: string,
  baseUrl: URL,
): string {
  let parsed: URL;
  try {
    parsed = new URL(location, baseUrl);
  } catch {
    return location;
  }
  if (parsed.origin === externalOrigin) {
    return `${previewOrigin}${normalizeExternalTargetPath(parsed)}${parsed.hash}`;
  }
  return location;
}

function shouldInjectHtml(status: number, headers: Headers): boolean {
  if (status >= 300 && status < 400) {
    return false;
  }
  const contentType = headers.get('content-type');
  if (contentType === null) {
    return false;
  }
  const normalized = contentType.trim().toLowerCase();
  return normalized.startsWith('text/html') && !normalized.startsWith('text/event-stream');
}

function getSetCookies(headers: Headers): string[] {
  const candidate = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof candidate.getSetCookie === 'function') {
    return candidate.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function rewriteCookie(cookie: string, insecurePreview: boolean): string {
  const [nameValue, ...attributes] = cookie.split(';');
  const kept: string[] = [];
  for (const raw of attributes) {
    const attribute = raw.trim();
    if (attribute.length === 0) {
      continue;
    }
    if (/^domain\s*=/i.test(attribute)) {
      continue;
    }
    if (insecurePreview) {
      if (/^secure\s*$/i.test(attribute)) {
        continue;
      }
      const sameSite = /^samesite\s*=\s*none\s*$/i.exec(attribute);
      if (sameSite !== null) {
        kept.push('SameSite=Lax');
        continue;
      }
    }
    kept.push(attribute);
  }
  return kept.length > 0 ? `${nameValue}; ${kept.join('; ')}` : (nameValue ?? '');
}

export function failureResponse(
  error: unknown,
  status: number,
  theme: PreviewTheme | undefined,
  retryHref: string,
): Response {
  const detail =
    error instanceof PreviewExternalUrlException
      ? error.message
      : `Could not open website: ${error instanceof Error ? error.message : 'invalid target'}`;
  return previewErrorResponse(status, 'Website unavailable', detail, { retryHref, theme });
}

export function describeNetworkFailure(target: URL, error: unknown): string {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return `timed out while opening ${target.host}`;
  }
  const reason = error instanceof Error && error.message ? error.message : 'network error';
  return `could not reach ${target.host}: ${reason}`;
}

export function redirectMethodAfter(status: number, method: string): string {
  if (status === 303 && method !== 'HEAD') {
    return 'GET';
  }
  if ((status === 301 || status === 302) && method === 'POST') {
    return 'GET';
  }
  return method;
}
