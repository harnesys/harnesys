import { lookup } from 'node:dns/promises';
import type { HookHttpFetch } from 'harnesys';
import {
  isIpLiteral,
  isPrivateAddress,
  normalizeHost,
  stripHostBrackets,
} from '../../domain/browser/host-allowlist.ts';
import { pinnedFetch } from './pinned-fetch.ts';

export { isPrivateAddress };

export const DEFAULT_MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

export interface EgressRule {
  hosts: string[];
  userHost?: { field: string; suffixes?: string[]; allowPrivate: boolean };
}

export type EgressVerdict =
  | { allowed: true; url: URL; addresses: string[] }
  | { allowed: false; reason?: string };

export class EgressBlockedError extends Error {
  readonly code = 'EGRESS_BLOCKED';
  readonly reason: string;

  constructor(reason: string) {
    super(`egress blocked: ${reason}`);
    this.name = 'EgressBlockedError';
    this.reason = reason;
  }
}

export interface PublicEgressOptions {
  allowHttp?: boolean;
  allowedHosts?: readonly string[] | null;
  lookup?: DnsLookupFn;
}

export type EgressFetchImpl = (
  url: URL,
  init: RequestInit,
  addresses: readonly string[],
) => Promise<Response>;

export interface FetchWithEgressOptions {
  validate: (url: URL) => Promise<EgressVerdict>;
  maxRedirects?: number;
  followRedirects?: boolean;
  fetchImpl?: EgressFetchImpl;
}

const defaultLookup: DnsLookupFn = (hostname) => lookup(hostname, { all: true });

export async function resolveHostAddresses(
  hostname: string,
  lookupFn: DnsLookupFn = defaultLookup,
): Promise<string[]> {
  const host = stripHostBrackets(hostname);
  if (host === '') {
    return [];
  }
  if (isIpLiteral(host)) {
    return [host];
  }
  try {
    const entries = await lookupFn(host);
    return entries.map((entry) => entry.address);
  } catch {
    return [];
  }
}

export async function checkEgress(
  rule: EgressRule,
  userHost: string | null,
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultLookup,
): Promise<EgressVerdict> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'invalid URL' };
  }
  const allowPrivate = rule.userHost?.allowPrivate === true;
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && allowPrivate && isLoopback(url.hostname))
  ) {
    return { allowed: false, reason: `protocol "${url.protocol}" is not allowed` };
  }
  if (!hostAllowed(rule, userHost, url.hostname)) {
    return { allowed: false, reason: `host "${url.hostname}" is not allowed` };
  }
  const addresses = await resolveHostAddresses(url.hostname, lookupFn);
  if (addresses.length === 0) {
    return { allowed: false, reason: 'DNS resolution failed' };
  }
  if (!allowPrivate && addresses.some((address) => isPrivateAddress(address))) {
    return { allowed: false, reason: 'private network addresses are blocked' };
  }
  return { allowed: true, url, addresses };
}

export async function checkPublicEgress(
  rawUrl: string | URL,
  options: PublicEgressOptions = {},
): Promise<EgressVerdict> {
  let url: URL;
  try {
    url = rawUrl instanceof URL ? new URL(rawUrl.toString()) : new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'invalid URL' };
  }
  const allowHttp = options.allowHttp === true;
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    return { allowed: false, reason: `protocol "${url.protocol}" is not allowed` };
  }
  const host = normalizeHost(url.hostname);
  if (host === '') {
    return { allowed: false, reason: 'host is empty' };
  }
  if (
    options.allowedHosts !== undefined &&
    options.allowedHosts !== null &&
    !options.allowedHosts.some((pattern) => matchHost(pattern, host))
  ) {
    return { allowed: false, reason: `host "${host}" is not allowed` };
  }
  if (!allowHttp && (host === 'localhost' || host.endsWith('.localhost'))) {
    return { allowed: false, reason: 'private network addresses are blocked' };
  }
  const addresses = await resolveHostAddresses(host, options.lookup ?? defaultLookup);
  if (addresses.length === 0) {
    return { allowed: false, reason: 'DNS resolution failed' };
  }
  if (!allowHttp && addresses.some((address) => isPrivateAddress(address))) {
    return { allowed: false, reason: 'private network addresses are blocked' };
  }
  return { allowed: true, url, addresses };
}

function parseInitialUrl(rawUrl: string | URL): URL {
  try {
    return rawUrl instanceof URL ? new URL(rawUrl.toString()) : new URL(rawUrl);
  } catch {
    throw new EgressBlockedError('invalid URL');
  }
}

function redirectLocationOf(response: Response, followRedirects: boolean): string | null {
  if (!followRedirects || !REDIRECT_STATUSES.has(response.status)) {
    return null;
  }
  const location = response.headers.get('location');
  return location !== null && location.trim() !== '' ? location : null;
}

function nextRedirectInit(
  currentInit: RequestInit,
  status: number,
  currentUrl: URL,
  nextUrl: URL,
): RequestInit {
  const crossOrigin = nextUrl.origin !== currentUrl.origin;
  const method = (currentInit.method ?? 'GET').toUpperCase();
  const switchToGet = status === 303 || ((status === 301 || status === 302) && method === 'POST');
  const headers = new Headers(currentInit.headers);
  if (crossOrigin) {
    headers.delete('authorization');
    headers.delete('cookie');
    headers.delete('proxy-authorization');
  }
  if (switchToGet) {
    headers.delete('content-type');
    headers.delete('content-length');
  }
  return {
    ...currentInit,
    method: switchToGet ? 'GET' : currentInit.method,
    body: switchToGet ? undefined : currentInit.body,
    headers,
    redirect: 'manual',
  };
}

function resolveRedirectUrl(location: string, base: URL): URL {
  try {
    return new URL(location, base);
  } catch {
    throw new EgressBlockedError('invalid redirect location');
  }
}

export async function fetchWithEgress(
  rawUrl: string | URL,
  init: RequestInit,
  options: FetchWithEgressOptions,
): Promise<Response> {
  let currentUrl = parseInitialUrl(rawUrl);
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const followRedirects = options.followRedirects !== false;
  const executeFetch = options.fetchImpl ?? pinnedFetch;
  let currentInit: RequestInit = { ...init, redirect: 'manual' };

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const verdict = await options.validate(currentUrl);
    if (!verdict.allowed) {
      throw new EgressBlockedError(verdict.reason ?? 'target URL is not allowed');
    }
    const response = await executeFetch(verdict.url, currentInit, verdict.addresses);
    const location = redirectLocationOf(response, followRedirects);
    if (location === null) {
      return response;
    }
    await response.body?.cancel().catch(() => undefined);
    if (hop === maxRedirects) {
      throw new EgressBlockedError(`too many redirects (max ${maxRedirects})`);
    }
    const nextUrl = resolveRedirectUrl(location, verdict.url);
    currentInit = nextRedirectInit(currentInit, response.status, verdict.url, nextUrl);
    currentUrl = nextUrl;
  }
  throw new EgressBlockedError(`too many redirects (max ${maxRedirects})`);
}

export function createHookHttpFetch(
  options: Omit<PublicEgressOptions, 'allowHttp'> & {
    maxRedirects?: number;
    fetchImpl?: EgressFetchImpl;
  } = {},
): HookHttpFetch {
  return (url, init) =>
    fetchWithEgress(url, init, {
      validate: (target) =>
        checkPublicEgress(target, {
          allowHttp: false,
          allowedHosts: options.allowedHosts,
          lookup: options.lookup,
        }),
      maxRedirects: options.maxRedirects,
      fetchImpl: options.fetchImpl,
    });
}

function hostAllowed(rule: EgressRule, userHost: string | null, hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (host === '') {
    return false;
  }
  if (rule.hosts.some((pattern) => matchHost(pattern, host))) {
    return true;
  }
  if (!rule.userHost || !userHost) {
    return false;
  }
  let candidate = host;
  try {
    candidate = normalizeHost(new URL(userHost).hostname);
  } catch {
    if (rule.userHost.suffixes && rule.userHost.suffixes.length > 0) {
      return false;
    }
    candidate = normalizeHost(userHost);
  }
  if (candidate !== host) {
    return false;
  }
  const suffixes = rule.userHost.suffixes ?? [];
  return suffixes.length === 0 || suffixes.some((suffix) => matchHostSuffix(host, suffix));
}

function matchHostSuffix(host: string, suffix: string): boolean {
  const normalizedSuffix = normalizeHost(suffix);
  if (normalizedSuffix === '') {
    return false;
  }
  if (normalizedSuffix.startsWith('.')) {
    return host.length > normalizedSuffix.length && host.endsWith(normalizedSuffix);
  }
  return host === normalizedSuffix || host.endsWith(`.${normalizedSuffix}`);
}

function matchHost(pattern: string, host: string): boolean {
  const normalized = normalizeHost(pattern);
  if (normalized === '') {
    return false;
  }
  if (normalized === '*') {
    return true;
  }
  if (normalized.startsWith('*.')) {
    const bare = normalized.slice(2);
    return host === bare || host.endsWith(`.${bare}`);
  }
  return host === normalized;
}

function isLoopback(hostname: string): boolean {
  const host = stripHostBrackets(hostname);
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '::ffff:127.0.0.1'
  );
}
