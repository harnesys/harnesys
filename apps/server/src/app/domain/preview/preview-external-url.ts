import { PreviewExternalUrlException } from './preview.error.ts';

const SCHEME_PREFIX_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;
const SCHEME_WITHOUT_SLASHES_PATTERN = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
  '.metadata',
];

export function normalizeExternalUrlInput(raw: string): URL {
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new PreviewExternalUrlException('enter a website address');
  }
  if (trimmed.includes('\0')) {
    throw new PreviewExternalUrlException('the website address contains invalid characters');
  }
  let candidate: string;
  if (SCHEME_PREFIX_PATTERN.test(trimmed)) {
    candidate = trimmed;
  } else if (SCHEME_WITHOUT_SLASHES_PATTERN.test(trimmed)) {
    throw new PreviewExternalUrlException('only http:// and https:// addresses are supported');
  } else {
    candidate = `https://${trimmed}`;
  }
  return parseExternalUrl(candidate);
}

export function parseExternalUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PreviewExternalUrlException('the website address is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PreviewExternalUrlException('only http:// and https:// addresses are supported');
  }
  if (url.username !== '' || url.password !== '') {
    throw new PreviewExternalUrlException('website addresses with credentials are not supported');
  }
  if (url.hostname === '') {
    throw new PreviewExternalUrlException('the website address has no hostname');
  }
  assertAllowedExternalHostname(url.hostname);
  return url;
}

export function assertAllowedExternalHostname(hostname: string): void {
  const lower = hostname.toLowerCase();
  if (lower === '') {
    throw new PreviewExternalUrlException('the website address has no hostname');
  }
  const unbracketed = stripIpv6Brackets(lower);
  if (unbracketed.includes(':')) {
    const parsed = parseIpv6(unbracketed);
    if (parsed === null) {
      throw new PreviewExternalUrlException('the website address has an invalid IPv6 hostname');
    }
    if (isBlockedIpv6(parsed)) {
      throw new PreviewExternalUrlException(
        'local, private, and reserved network addresses are not allowed',
      );
    }
    return;
  }
  const normalizedName = lower.replace(/\.+$/, '');
  const ipv4 = parseIpv4(normalizedName);
  if (ipv4 !== null) {
    if (isBlockedIpv4(ipv4)) {
      throw new PreviewExternalUrlException(
        'local, private, and reserved network addresses are not allowed',
      );
    }
    return;
  }
  if (isBlockedHostname(normalizedName)) {
    throw new PreviewExternalUrlException('local and internal hostnames are not allowed');
  }
}

export function isIpLiteralHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  const unbracketed = stripIpv6Brackets(lower);
  if (unbracketed.includes(':')) {
    return parseIpv6(unbracketed) !== null;
  }
  return parseIpv4(lower.replace(/\.+$/, '')) !== null;
}

export function isBlockedIpAddress(address: string): boolean {
  const trimmed = address.trim().toLowerCase();
  const withoutZone = trimmed.includes('%') ? trimmed.slice(0, trimmed.indexOf('%')) : trimmed;
  const ipv4 = parseIpv4(withoutZone);
  if (ipv4 !== null) {
    return isBlockedIpv4(ipv4);
  }
  const ipv6 = parseIpv6(stripIpv6Brackets(withoutZone));
  if (ipv6 === null) {
    return true;
  }
  return isBlockedIpv6(ipv6);
}

export function normalizeExternalTargetPath(url: URL): string {
  const pathname = url.pathname.startsWith('/') ? url.pathname : `/${url.pathname}`;
  const collapsed = pathname.replace(/^\/+/, '/');
  return `${collapsed}${url.search}`;
}

export function normalizeExternalRequestPath(pathAndQuery: string): string {
  if (pathAndQuery.includes('\0')) {
    throw new PreviewExternalUrlException('the target path contains invalid characters');
  }
  if (!pathAndQuery.startsWith('/')) {
    throw new PreviewExternalUrlException('the target path must start with /');
  }
  if (pathAndQuery.startsWith('//')) {
    throw new PreviewExternalUrlException('the target path must not start with //');
  }
  if (pathAndQuery.includes('\\')) {
    throw new PreviewExternalUrlException('the target path contains invalid characters');
  }
  return pathAndQuery;
}

export function normalizeExternalOrigin(externalOrigin: string): URL {
  const originUrl = parseExternalUrl(externalOrigin);
  if (originUrl.pathname !== '/' || originUrl.search !== '' || originUrl.hash !== '') {
    throw new PreviewExternalUrlException('the preview website origin is invalid');
  }
  return originUrl;
}

export function buildExternalTargetUrl(externalOrigin: string, pathAndQuery: string): URL {
  const originUrl = normalizeExternalOrigin(externalOrigin);
  const path = normalizeExternalRequestPath(pathAndQuery);
  let target: URL;
  try {
    target = new URL(`${originUrl.origin}${path}`);
  } catch {
    throw new PreviewExternalUrlException('the target path is invalid');
  }
  if (target.origin !== originUrl.origin || target.protocol !== originUrl.protocol) {
    throw new PreviewExternalUrlException('the target path must stay on the preview website');
  }
  return target;
}

function isBlockedHostname(hostname: string): boolean {
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return true;
  }
  if (hostname.startsWith('metadata.') || hostname.startsWith('instance-data.')) {
    return true;
  }
  return BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function parseIpv4(raw: string): number | null {
  if (!IPV4_PATTERN.test(raw)) {
    return null;
  }
  const parts = raw.split('.');
  let value = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null;
    }
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function isBlockedIpv4(value: number): boolean {
  const first = (value >>> 24) & 0xff;
  const second = (value >>> 16) & 0xff;
  if (first === 0 || first === 10 || first === 127) {
    return true;
  }
  if (first === 100 && second >= 64 && second <= 127) {
    return true;
  }
  if (first === 169 && second === 254) {
    return true;
  }
  if (first === 172 && second >= 16 && second <= 31) {
    return true;
  }
  if (first === 192 && second === 168) {
    return true;
  }
  if (first === 198 && (second === 18 || second === 19)) {
    return true;
  }
  return first >= 224;
}

function parseIpv6(raw: string): bigint | null {
  const text = raw.toLowerCase();
  if (!text.includes(':')) {
    return null;
  }
  if (text.indexOf('::') !== text.lastIndexOf('::')) {
    return null;
  }
  const hasDouble = text.includes('::');
  const split = hasDouble ? text.split('::') : [text];
  const headRaw = split[0] ?? '';
  const tailRaw = hasDouble ? (split[1] ?? '') : null;
  const head = headRaw === '' ? [] : headRaw.split(':');
  const tail = tailRaw === null || tailRaw === '' ? [] : tailRaw.split(':');
  const lastGroup = tail.length > 0 ? tail : head;
  if (!expandEmbeddedIpv4(lastGroup)) {
    return null;
  }
  const total = head.length + tail.length;
  if (hasDouble ? total > 7 : total !== 8) {
    return null;
  }
  const zeroCount = hasDouble ? 8 - total : 0;
  return combineIpv6Groups(head, zeroCount, tail);
}

function expandEmbeddedIpv4(lastGroup: string[]): boolean {
  const last = lastGroup[lastGroup.length - 1];
  if (!last?.includes('.')) {
    return true;
  }
  const ipv4 = parseIpv4(last);
  if (ipv4 === null) {
    return false;
  }
  lastGroup.splice(
    lastGroup.length - 1,
    1,
    ((ipv4 >>> 16) & 0xffff).toString(16),
    (ipv4 & 0xffff).toString(16),
  );
  return true;
}

function combineIpv6Groups(head: string[], zeroCount: number, tail: string[]): bigint | null {
  const groups = [...head, ...Array<string>(zeroCount).fill('0'), ...tail];
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) {
      return null;
    }
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function isBlockedIpv6(value: bigint): boolean {
  if (value === 0n || value === 1n) {
    return true;
  }
  const firstByte = Number((value >> 120n) & 0xffn);
  const secondByte = Number((value >> 112n) & 0xffn);
  if ((firstByte & 0xfe) === 0xfc) {
    return true;
  }
  if (firstByte === 0xfe && (secondByte & 0xc0) === 0x80) {
    return true;
  }
  if (firstByte === 0xff) {
    return true;
  }
  const prefix = value >> 32n;
  if (prefix === 0xffffn || prefix === 0n) {
    return isBlockedIpv4(Number(value & 0xffffffffn));
  }
  return false;
}
