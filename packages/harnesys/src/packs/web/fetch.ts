import { DEFAULT_HTTP_TIMEOUT_MS, MAX_HTTP_TIMEOUT_MS, METHODS } from '../../constants.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import {
  assertHttpUrl,
  assertPublicHost,
  defaultHostLookup,
  type HostLookup,
  readBoundedText,
  stripHeaders,
} from './fetch-guard.ts';
import { hostFromUrlInput, type NetHostGate, netHostToolGate } from './net-host-gate.ts';

export { isPrivateIpAddress } from './fetch-guard.ts';

export const DEFAULT_FETCH_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const MAX_FETCH_REDIRECTS = 5;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization']);
const BODY_HEADERS = new Set(['content-length', 'content-type']);

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface FetchToolOptions {
  allowPrivateNetwork?: boolean;
  maxResponseBytes?: number;
  lookup?: HostLookup;
  fetchImpl?: FetchLike;
  netHost?: NetHostGate;
}

interface FetchRequestState {
  url: URL;
  method: string;
  headers: Record<string, string> | undefined;
  body: string | undefined;
}

function nextRedirectState(
  current: FetchRequestState,
  status: number,
  location: string,
): FetchRequestState {
  const nextUrl = assertHttpUrl(new URL(location, current.url).toString());
  let headers = current.headers;
  if (nextUrl.origin !== current.url.origin && headers !== undefined) {
    headers = stripHeaders(headers, SENSITIVE_HEADERS);
  }
  const dropBody =
    status === 303 || ((status === 301 || status === 302) && current.method === 'POST');
  if (!dropBody) {
    return { url: nextUrl, method: current.method, headers, body: current.body };
  }
  return {
    url: nextUrl,
    method: 'GET',
    headers: headers === undefined ? undefined : stripHeaders(headers, BODY_HEADERS),
    body: undefined,
  };
}

async function fetchWithRedirects(
  initial: FetchRequestState,
  signal: AbortSignal,
  config: { allowPrivateNetwork: boolean; lookup: HostLookup; fetchImpl: FetchLike },
): Promise<Response> {
  let state = initial;
  for (let hop = 0; hop <= MAX_FETCH_REDIRECTS; hop += 1) {
    if (!config.allowPrivateNetwork) {
      await assertPublicHost(state.url, config.lookup);
    }
    const candidate = await config.fetchImpl(state.url.toString(), {
      method: state.method,
      headers: state.headers,
      body: state.body,
      signal,
      redirect: 'manual',
    });
    const location = candidate.headers.get('location');
    if (!REDIRECT_STATUSES.has(candidate.status) || location === null) {
      return candidate;
    }
    await candidate.body?.cancel().catch(() => undefined);
    if (hop === MAX_FETCH_REDIRECTS) {
      throw new Error(`http: too many redirects (max ${MAX_FETCH_REDIRECTS})`);
    }
    state = nextRedirectState(state, candidate.status, location);
  }
  throw new Error(`http: too many redirects (max ${MAX_FETCH_REDIRECTS})`);
}

function createTimedAbort(parent: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParent = (): void => {
    controller.abort();
  };
  if (parent?.aborted) {
    controller.abort();
  } else {
    parent?.addEventListener('abort', onParent, { once: true });
  }
  return {
    signal: controller.signal,
    dispose: (): void => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onParent);
    },
  };
}

interface FetchToolInput {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout_ms?: number;
}

function buildInitialState(parsed: FetchToolInput): FetchRequestState {
  const url = assertHttpUrl(parsed.url);
  const method = parsed.method ?? 'GET';
  return {
    url,
    method,
    headers: parsed.headers === undefined ? undefined : { ...parsed.headers },
    body:
      parsed.body !== undefined && method !== 'GET' && method !== 'HEAD' ? parsed.body : undefined,
  };
}

function mapFetchError(
  error: unknown,
  parentSignal: AbortSignal | undefined,
  timeoutSignal: AbortSignal,
  timeoutMs: number,
): Error {
  if (parentSignal?.aborted) {
    return new Error('http aborted');
  }
  if (timeoutSignal.aborted) {
    return new Error(`http timed out after ${timeoutMs}ms`);
  }
  return error instanceof Error ? error : new Error('http failed');
}

export function fetchTool(options: FetchToolOptions = {}): ToolDefinition {
  const allowPrivateNetwork = options.allowPrivateNetwork === true;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_FETCH_MAX_RESPONSE_BYTES;
  const lookup = options.lookup ?? defaultHostLookup;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));

  return tool('fetch', {
    group: 'core',
    description: 'HTTP request (GET/POST/PUT/PATCH/DELETE/HEAD). Only http/https URLs.',
    operations: ['network'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        method: { type: 'string', enum: [...METHODS] },
        headers: { type: 'object', additionalProperties: { type: 'string' } },
        body: { type: 'string' },
        timeout_ms: { type: 'integer', minimum: 1 },
      },
      required: ['url'],
    },
    gate: (input, scope) => netHostToolGate(hostFromUrlInput(input), options.netHost, scope),
    async execute(input, ctx) {
      const parsed = input as FetchToolInput;
      const initial = buildInitialState(parsed);
      const timeoutMs = Math.min(parsed.timeout_ms ?? DEFAULT_HTTP_TIMEOUT_MS, MAX_HTTP_TIMEOUT_MS);
      const started = performance.now();
      const abort = createTimedAbort(ctx.signal, timeoutMs);
      try {
        const response = await fetchWithRedirects(initial, abort.signal, {
          allowPrivateNetwork,
          lookup,
          fetchImpl,
        });
        const body = await readBoundedText(response, maxResponseBytes);
        return {
          status: response.status,
          ok: response.ok,
          statusText: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          body,
          durationMs: Math.round(performance.now() - started),
        };
      } catch (error) {
        throw mapFetchError(error, ctx.signal, abort.signal, timeoutMs);
      } finally {
        abort.dispose();
      }
    },
  });
}
