import { lookup } from 'node:dns/promises';

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_MAX_REDIRECTS = 5;

export type HookDnsLookup = (hostname: string) => Promise<Array<{ address: string }>>;

export interface SafeHookFetchOptions {
  maxRedirects?: number;
  lookup?: HookDnsLookup;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
}

function stripBrackets(host: string): string {
  const trimmed = host.trim().toLowerCase().replace(/\.$/, '');
  return trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
}

function isPrivateV4(octets: readonly number[]): boolean {
  const [a = 0, b = 0] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function v4FromHex(hex8: string): string {
  return [0, 2, 4, 6]
    .map((offset) => Number.parseInt(hex8.slice(offset, offset + 2), 16))
    .join('.');
}

function expandTrailingV4(value: string): string | null {
  const lastColon = value.lastIndexOf(':');
  if (lastColon === -1 || !value.slice(lastColon + 1).includes('.')) {
    return value;
  }
  const octets = value.slice(lastColon + 1).split('.');
  if (octets.length !== 4) {
    return null;
  }
  const bytes = octets.map((part) => (/^\d{1,3}$/.test(part) ? Number.parseInt(part, 10) : -1));
  if (bytes.some((octet) => octet < 0 || octet > 255)) {
    return null;
  }
  const [a = 0, b = 0, c = 0, d = 0] = bytes;
  const high = ((a << 8) | b).toString(16);
  const low = ((c << 8) | d).toString(16);
  return `${value.slice(0, lastColon + 1)}${high}:${low}`;
}

function expandIpv6(value: string): string | null {
  if (!value.includes(':')) {
    return null;
  }
  const normalized = expandTrailingV4(value);
  if (normalized === null) {
    return null;
  }
  const sections = normalized.split('::');
  if (sections.length > 2) {
    return null;
  }
  const compressed = sections.length === 2;
  const head = (sections[0] ?? '').split(':').filter((part) => part !== '');
  const tail = compressed ? (sections[1] ?? '').split(':').filter((part) => part !== '') : [];
  const missing = 8 - head.length - tail.length;
  if (compressed && missing < 0) {
    return null;
  }
  const groups = compressed
    ? [...head, ...Array<string>(Math.max(missing, 0)).fill('0'), ...tail]
    : head;
  if (groups.length !== 8 || !groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
    return null;
  }
  return groups
    .map((group) => group.padStart(4, '0'))
    .join('')
    .toLowerCase();
}

export function isPrivateIpAddress(ip: string): boolean {
  const value = stripBrackets(ip);
  if (value.includes('%')) {
    return true;
  }
  const v4 = value.match(IPV4_RE);
  if (v4) {
    const octets = v4.slice(1).map((part) => Number.parseInt(part, 10));
    return octets.some((octet) => octet > 255) || isPrivateV4(octets);
  }
  const expanded = expandIpv6(value);
  if (expanded === null) {
    return true;
  }
  if (expanded.startsWith('000000000000000000000000')) {
    return true;
  }
  if (
    expanded.startsWith('00000000000000000000ffff') ||
    expanded.startsWith('0000000000000000ffff0000')
  ) {
    return isPrivateIpAddress(v4FromHex(expanded.slice(-8)));
  }
  if (
    expanded.startsWith('0064ff9b0000000000000000') ||
    expanded.startsWith('0064ff9b0001') ||
    expanded.startsWith('0100000000000000')
  ) {
    return true;
  }
  if (expanded.startsWith('2002')) {
    return isPrivateIpAddress(v4FromHex(expanded.slice(4, 12)));
  }
  const firstByte = expanded.slice(0, 2);
  const secondByte = expanded.slice(2, 4);
  return (
    firstByte === 'fc' ||
    firstByte === 'fd' ||
    firstByte === 'ff' ||
    (firstByte === 'fe' && secondByte >= '80' && secondByte <= 'bf')
  );
}

function isIpLiteral(host: string): boolean {
  const stripped = stripBrackets(host);
  const withoutZone = stripped.includes('%') ? stripped.slice(0, stripped.indexOf('%')) : stripped;
  return IPV4_RE.test(withoutZone) || withoutZone.includes(':');
}

async function assertPublicUrl(rawUrl: string, lookupFn: HookDnsLookup): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('egress blocked: invalid URL');
  }
  if (url.protocol !== 'https:') {
    throw new Error(`egress blocked: protocol "${url.protocol}" is not allowed`);
  }
  const host = stripBrackets(url.hostname);
  if (host === '' || host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error(`egress blocked: private host "${host}" is not allowed`);
  }
  if (isIpLiteral(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error(`egress blocked: private IP "${host}" is not allowed`);
    }
    return url;
  }
  const entries = await lookupFn(host).catch(() => [] as Array<{ address: string }>);
  if (entries.length === 0) {
    throw new Error(`egress blocked: DNS lookup failed for "${host}"`);
  }
  if (entries.some((entry) => isPrivateIpAddress(entry.address))) {
    throw new Error(`egress blocked: host "${host}" resolves to a private IP`);
  }
  return url;
}

function stripCrossOriginHeaders(headers: Headers): Headers {
  headers.delete('authorization');
  headers.delete('cookie');
  headers.delete('proxy-authorization');
  return headers;
}

export function createDefaultSafeHookFetch(
  options: SafeHookFetchOptions = {},
): (url: string, init: RequestInit) => Promise<Response> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const lookupFn: HookDnsLookup = options.lookup ?? ((host) => lookup(host, { all: true }));
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return async (rawUrl: string, init: RequestInit): Promise<Response> => {
    let currentUrl = await assertPublicUrl(rawUrl, lookupFn);
    let currentInit: RequestInit = { ...init, redirect: 'manual' };

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const response = await fetchImpl(currentUrl.toString(), currentInit);
      if (!REDIRECT_STATUSES.has(response.status)) {
        return response;
      }
      const location = response.headers.get('location');
      if (location === null || location.trim() === '') {
        return response;
      }
      await response.body?.cancel().catch(() => undefined);
      if (hop === maxRedirects) {
        throw new Error(`egress blocked: too many redirects (max ${maxRedirects})`);
      }
      const nextUrl = await assertPublicUrl(new URL(location, currentUrl).toString(), lookupFn);
      const crossOrigin = nextUrl.origin !== currentUrl.origin;
      const method = (currentInit.method ?? 'GET').toUpperCase();
      const switchToGet =
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === 'POST');
      const headers = crossOrigin
        ? stripCrossOriginHeaders(new Headers(currentInit.headers))
        : new Headers(currentInit.headers);
      if (switchToGet) {
        headers.delete('content-type');
        headers.delete('content-length');
      }
      currentUrl = nextUrl;
      currentInit = {
        ...currentInit,
        method: switchToGet ? 'GET' : currentInit.method,
        body: switchToGet ? undefined : currentInit.body,
        headers,
        redirect: 'manual',
      };
    }
    throw new Error(`egress blocked: too many redirects (max ${maxRedirects})`);
  };
}
