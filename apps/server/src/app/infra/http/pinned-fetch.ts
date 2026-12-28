import type { LookupOneOptions } from 'node:dns';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isIpLiteral, stripHostBrackets } from '../../domain/browser/host-allowlist.ts';

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

interface PinnedEntry {
  address: string;
  family: 4 | 6;
}

type RequestBodyLike =
  | string
  | Uint8Array
  | ArrayBuffer
  | ArrayBufferView
  | URLSearchParams
  | Blob
  | ReadableStream
  | FormData
  | null
  | undefined;

function selectPinnedEntry(
  entries: readonly PinnedEntry[],
  family: number | string | undefined,
): PinnedEntry | undefined {
  if (family === 4 || family === 6) {
    return entries.find((entry) => entry.family === family) ?? entries[0];
  }
  return entries[0];
}

function buildPinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries: PinnedEntry[] = addresses.map((raw) => {
    const address = stripHostBrackets(raw);
    return { address, family: address.includes(':') ? 6 : 4 };
  });
  const fn = (
    _hostname: string,
    options: LookupOneOptions & { all?: boolean },
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | PinnedEntry[],
      family?: number,
    ) => void,
  ): void => {
    if (entries.length === 0) {
      callback(new Error('no pinned IP addresses available'), '');
      return;
    }
    if (options.all) {
      callback(null, entries);
      return;
    }
    const chosen = selectPinnedEntry(entries, options.family);
    if (chosen === undefined) {
      callback(new Error('no pinned IP addresses available'), '');
      return;
    }
    callback(null, chosen.address, chosen.family);
  };
  return fn as LookupFunction;
}

function abortErrorOf(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }
  const error = new Error(
    typeof signal.reason === 'string' && signal.reason !== ''
      ? signal.reason
      : 'The operation was aborted.',
  );
  error.name = 'AbortError';
  return error;
}

async function encodeBody(body: RequestBodyLike): Promise<Uint8Array | undefined> {
  if (body === undefined || body === null) {
    return undefined;
  }
  if (typeof body === 'string') {
    return new TextEncoder().encode(body);
  }
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof URLSearchParams) {
    return new TextEncoder().encode(body.toString());
  }
  if (body instanceof Blob) {
    return new Uint8Array(await body.arrayBuffer());
  }
  return new Uint8Array(await new Response(body).arrayBuffer());
}

function normalizeRequestHeaders(
  headers: Headers,
  bodyLength: number | undefined,
): Record<string, string> {
  if (bodyLength !== undefined && !headers.has('content-length')) {
    headers.set('content-length', String(bodyLength));
  }
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function toWebHeaders(res: IncomingMessage, decoded: boolean): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(res.headers)) {
    if (value === undefined) {
      continue;
    }
    const lower = key.toLowerCase();
    if (decoded && (lower === 'content-encoding' || lower === 'content-length')) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

function decodedStreamOf(res: IncomingMessage): { stream: Readable; decoded: boolean } {
  const encoding = res.headers['content-encoding']?.toLowerCase().trim();
  if (encoding === 'gzip' || encoding === 'x-gzip') {
    const gunzip = createGunzip();
    res.pipe(gunzip);
    return { stream: gunzip, decoded: true };
  }
  if (encoding === 'deflate') {
    const inflate = createInflate();
    res.pipe(inflate);
    return { stream: inflate, decoded: true };
  }
  if (encoding === 'br') {
    const brotli = createBrotliDecompress();
    res.pipe(brotli);
    return { stream: brotli, decoded: true };
  }
  return { stream: res, decoded: false };
}

function toReadableStream(
  res: IncomingMessage,
  stream: Readable,
  signal: AbortSignal | null | undefined,
): ReadableStream<Uint8Array> {
  let finished = false;
  let onAbort: (() => void) | undefined;

  const cleanup = (): void => {
    if (onAbort !== undefined && signal !== undefined && signal !== null) {
      signal.removeEventListener('abort', onAbort);
      onAbort = undefined;
    }
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      onAbort = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        cleanup();
        stream.destroy();
        res.destroy();
        controller.error(abortErrorOf(signal as AbortSignal));
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });

      stream.on('data', (chunk: Buffer | Uint8Array | string) => {
        if (finished) {
          return;
        }
        const bytes =
          typeof chunk === 'string'
            ? new TextEncoder().encode(chunk)
            : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        controller.enqueue(bytes);
      });
      stream.on('end', () => {
        if (finished) {
          return;
        }
        finished = true;
        cleanup();
        controller.close();
      });
      stream.on('error', (error) => {
        if (finished) {
          return;
        }
        finished = true;
        cleanup();
        res.destroy();
        controller.error(error);
      });
    },
    cancel() {
      finished = true;
      cleanup();
      stream.destroy();
      res.destroy();
    },
  });
}

/**
 * Executes an HTTP or HTTPS request pinned strictly to pre-validated IP addresses,
 * preserving the Host header and TLS SNI / certificate hostname validation while
 * closing DNS-rebinding TOCTOU windows. Never follows redirects automatically.
 */
export async function pinnedFetch(
  url: URL,
  init: RequestInit,
  pinnedAddresses: readonly string[],
): Promise<Response> {
  const signal = init.signal;
  if (signal?.aborted) {
    throw abortErrorOf(signal);
  }
  const method = (init.method ?? 'GET').toUpperCase();
  const bodyBytes =
    method === 'GET' || method === 'HEAD'
      ? undefined
      : await encodeBody(init.body as RequestBodyLike);
  const headers = normalizeRequestHeaders(new Headers(init.headers), bodyBytes?.byteLength);
  const hostname = stripHostBrackets(url.hostname);
  const isHttps = url.protocol === 'https:';
  const defaultPort = isHttps ? 443 : 80;
  const port = url.port !== '' ? Number.parseInt(url.port, 10) : defaultPort;
  const path = `${url.pathname}${url.search}`;
  const lookup = buildPinnedLookup(pinnedAddresses);

  return await new Promise<Response>((resolve, reject) => {
    let settled = false;
    const onPreResponseAbort = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      req.destroy();
      reject(abortErrorOf(signal as AbortSignal));
    };

    const requestOptions: https.RequestOptions = {
      hostname,
      port,
      path,
      method,
      headers,
      lookup,
      ...(isHttps && !isIpLiteral(hostname) ? { servername: hostname } : {}),
    };

    const transport = isHttps ? https : http;
    const req = transport.request(requestOptions, (res) => {
      if (settled) {
        res.destroy();
        return;
      }
      settled = true;
      signal?.removeEventListener('abort', onPreResponseAbort);
      const status = res.statusCode ?? 500;
      const statusText = res.statusMessage ?? '';
      if (method === 'HEAD' || NULL_BODY_STATUSES.has(status)) {
        res.resume();
        resolve(new Response(null, { status, statusText, headers: toWebHeaders(res, false) }));
        return;
      }
      const { stream, decoded } = decodedStreamOf(res);
      const webHeaders = toWebHeaders(res, decoded);
      const body = toReadableStream(res, stream, signal);
      resolve(new Response(body, { status, statusText, headers: webHeaders }));
    });

    req.on('error', (error) => {
      if (settled) {
        return;
      }
      settled = true;
      signal?.removeEventListener('abort', onPreResponseAbort);
      reject(error);
    });

    signal?.addEventListener('abort', onPreResponseAbort, { once: true });

    if (bodyBytes !== undefined && bodyBytes.byteLength > 0) {
      req.write(bodyBytes);
    }
    req.end();
  });
}
