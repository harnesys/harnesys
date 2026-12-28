import type { BrixContext } from '@harnesys/brix';
import { getConnInfo } from 'hono/bun';

const IPV4_PART_RE = /^(?:0|[1-9]\d{0,2})$/;
const IPV6_GROUP_RE = /^[0-9a-fA-F]{1,4}$/;
const IPV4_MASK_FULL = 0xffffffffn;
const IPV6_MASK_FULL = (1n << 128n) - 1n;
const IPV4_MAPPED_PREFIX = 0xffffn;

interface ParsedIp {
  readonly family: 4 | 6;
  readonly value: bigint;
  readonly canonical: string;
}

interface RawParsedIp {
  readonly family: 4 | 6;
  readonly value: bigint;
}

interface CidrEntry {
  readonly family: 4 | 6;
  readonly network: bigint;
  readonly mask: bigint;
}

export interface ResolveClientIpHeadersInput {
  peerIp?: string;
  forwardedFor?: string | null;
  realIp?: string | null;
  trustedProxies?: TrustedProxyMatcher | string;
}

function formatIpv4(value: bigint): string {
  return [24n, 16n, 8n, 0n].map((shift) => Number((value >> shift) & 0xffn)).join('.');
}

function formatIpv6(value: bigint): string {
  const groups = [112n, 96n, 80n, 64n, 48n, 32n, 16n, 0n].map((shift) =>
    Number((value >> shift) & 0xffffn),
  );
  let bestStart = -1;
  let bestLen = 0;
  let runStart = -1;
  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i] !== 0) {
      runStart = -1;
      continue;
    }
    runStart = runStart === -1 ? i : runStart;
    if (i - runStart + 1 > bestLen) {
      bestStart = runStart;
      bestLen = i - runStart + 1;
    }
  }
  const hex = (slice: number[]): string => slice.map((g) => g.toString(16)).join(':');
  return bestLen < 2
    ? hex(groups)
    : `${hex(groups.slice(0, bestStart))}::${hex(groups.slice(bestStart + bestLen))}`;
}

function parseRawIpv4(input: string): bigint | null {
  const parts = input.split('.');
  if (parts.length !== 4 || !parts.every((part) => IPV4_PART_RE.test(part))) {
    return null;
  }
  const octets = parts.map((part) => Number.parseInt(part, 10));
  if (octets.some((octet) => octet > 255)) {
    return null;
  }
  return octets.reduce((acc, octet) => (acc << 8n) | BigInt(octet), 0n);
}

function expandTrailingIpv4(value: string): string | null {
  const lastColon = value.lastIndexOf(':');
  if (lastColon === -1 || !value.slice(lastColon + 1).includes('.')) {
    return value;
  }
  const v4 = parseRawIpv4(value.slice(lastColon + 1));
  if (v4 === null) {
    return null;
  }
  return `${value.slice(0, lastColon + 1)}${Number((v4 >> 16n) & 0xffffn).toString(16)}:${Number(v4 & 0xffffn).toString(16)}`;
}

function parseRawIpv6(input: string): bigint | null {
  if (!input.includes(':')) {
    return null;
  }
  const zoneIndex = input.indexOf('%');
  const withoutZone = zoneIndex >= 0 ? input.slice(0, zoneIndex) : input;
  if (zoneIndex >= 0 && input.slice(zoneIndex + 1).trim() === '') {
    return null;
  }
  const normalized = expandTrailingIpv4(withoutZone);
  const sections = normalized?.split('::');
  if (!sections || sections.length > 2) {
    return null;
  }
  const compressed = sections.length === 2;
  const head = (sections[0] ?? '').split(':').filter(Boolean);
  const tail = compressed ? (sections[1] ?? '').split(':').filter(Boolean) : [];
  if (compressed && head.length + tail.length >= 8) {
    return null;
  }
  const groups = compressed
    ? [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail]
    : head;
  if (groups.length !== 8 || !groups.every((group) => IPV6_GROUP_RE.test(group))) {
    return null;
  }
  return groups.reduce((acc, group) => (acc << 16n) | BigInt(Number.parseInt(group, 16)), 0n);
}

function parseRawIp(input: string): RawParsedIp | null {
  const trimmed = input.trim();
  const cleaned = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  if (cleaned === '') {
    return null;
  }
  const v4 = parseRawIpv4(cleaned);
  if (v4 !== null) {
    return { family: 4, value: v4 };
  }
  const v6 = parseRawIpv6(cleaned);
  return v6 === null ? null : { family: 6, value: v6 };
}

export function parseIpAddress(input: string): ParsedIp | null {
  const raw = parseRawIp(input);
  if (raw === null) {
    return null;
  }
  if (raw.family === 4) {
    return { family: 4, value: raw.value, canonical: formatIpv4(raw.value) };
  }
  // Normalize IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) to canonical IPv4 so CIDR matching
  // and rate-limit keys behave consistently on dual-stack sockets.
  if (raw.value >> 32n === IPV4_MAPPED_PREFIX) {
    const v4 = raw.value & IPV4_MASK_FULL;
    return { family: 4, value: v4, canonical: formatIpv4(v4) };
  }
  return { family: 6, value: raw.value, canonical: formatIpv6(raw.value) };
}

function buildCidr(family: 4 | 6, value: bigint, prefix: number): CidrEntry {
  const bits = family === 4 ? 32 : 128;
  const full = family === 4 ? IPV4_MASK_FULL : IPV6_MASK_FULL;
  const mask = prefix === 0 ? 0n : (full << BigInt(bits - prefix)) & full;
  return { family, network: value & mask, mask };
}

function parseCidrWithPrefix(addrPart: string, prefixPart: string): CidrEntry | null {
  const raw = IPV4_PART_RE.test(prefixPart) ? parseRawIp(addrPart) : null;
  if (raw === null) {
    return null;
  }
  const prefix = Number.parseInt(prefixPart, 10);
  if (raw.family === 4) {
    return prefix <= 32 ? buildCidr(4, raw.value, prefix) : null;
  }
  if (prefix > 128) {
    return null;
  }
  if (raw.value >> 32n === IPV4_MAPPED_PREFIX && prefix >= 96) {
    return buildCidr(4, raw.value & IPV4_MASK_FULL, prefix - 96);
  }
  return buildCidr(6, raw.value, prefix);
}

function parseCidrEntry(rawEntry: string): CidrEntry | null {
  const parts = rawEntry.trim().split('/');
  if (parts.length === 1) {
    const parsed = parseIpAddress(parts[0] ?? '');
    return parsed === null
      ? null
      : buildCidr(parsed.family, parsed.value, parsed.family === 4 ? 32 : 128);
  }
  return parts.length === 2 ? parseCidrWithPrefix(parts[0] ?? '', parts[1] ?? '') : null;
}

function splitProxyEntries(raw: string | readonly string[] | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  return (typeof raw === 'string' ? raw.split(',') : raw)
    .map((item) => item.trim())
    .filter(Boolean);
}

const LOOPBACK_CIDRS: readonly CidrEntry[] = [
  parseCidrEntry('127.0.0.0/8') as CidrEntry,
  parseCidrEntry('::1/128') as CidrEntry,
];

export class TrustedProxyMatcher {
  private readonly entries: readonly CidrEntry[];

  constructor(extraEntries: readonly CidrEntry[] = []) {
    this.entries = [...LOOPBACK_CIDRS, ...extraEntries];
  }

  isTrusted(ip: string): boolean {
    const parsed = parseIpAddress(ip);
    return parsed !== null && this.isTrustedParsed(parsed);
  }

  private isTrustedParsed(ip: ParsedIp): boolean {
    return this.entries.some(
      (entry) => entry.family === ip.family && (ip.value & entry.mask) === entry.network,
    );
  }

  private resolveFromXff(xffHeader: string): { untrusted?: string; leftmostValid?: string } {
    const hops = xffHeader
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    let leftmostValid: string | undefined;
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      const parsed = parseIpAddress(hops[i] ?? '');
      if (parsed === null) {
        break;
      }
      leftmostValid = parsed.canonical;
      if (!this.isTrustedParsed(parsed)) {
        return { untrusted: parsed.canonical, leftmostValid };
      }
    }
    return { leftmostValid };
  }

  private resolveFromRealIp(realIpHeader: string, hasXff: boolean): string | undefined {
    const parsed = parseIpAddress(realIpHeader);
    return parsed !== null && (!hasXff || !this.isTrustedParsed(parsed))
      ? parsed.canonical
      : undefined;
  }

  resolveFromHeaders(args: {
    peerIp?: string;
    forwardedFor?: string | null;
    realIp?: string | null;
  }): string | undefined {
    const peer = typeof args.peerIp === 'string' ? parseIpAddress(args.peerIp) : null;
    if (peer === null) {
      return undefined;
    }
    if (!this.isTrustedParsed(peer)) {
      return peer.canonical;
    }
    const xffHeader = args.forwardedFor?.trim() ?? '';
    const xff = xffHeader !== '' ? this.resolveFromXff(xffHeader) : {};
    if (xff.untrusted !== undefined) {
      return xff.untrusted;
    }
    const realIpHeader = args.realIp?.trim() ?? '';
    const realIp =
      realIpHeader !== '' ? this.resolveFromRealIp(realIpHeader, xffHeader !== '') : undefined;
    return realIp ?? xff.leftmostValid ?? peer.canonical;
  }

  resolveFromContext(ctx: BrixContext): string | undefined {
    let peerIp: string | undefined;
    try {
      const remote = getConnInfo(ctx).remote.address;
      peerIp = typeof remote === 'string' ? remote : undefined;
    } catch {
      peerIp = undefined;
    }
    return this.resolveFromHeaders({
      peerIp,
      forwardedFor: ctx.req.header('x-forwarded-for'),
      realIp: ctx.req.header('x-real-ip'),
    });
  }
}

export const DEFAULT_TRUSTED_PROXIES = new TrustedProxyMatcher();

export function isValidTrustedProxiesConfig(raw: string): boolean {
  return splitProxyEntries(raw).every((token) => parseCidrEntry(token) !== null);
}

export function parseTrustedProxies(
  raw?: string | readonly string[] | TrustedProxyMatcher,
): TrustedProxyMatcher {
  if (raw instanceof TrustedProxyMatcher) {
    return raw;
  }
  const tokens = splitProxyEntries(raw);
  if (tokens.length === 0) {
    return DEFAULT_TRUSTED_PROXIES;
  }
  const entries = tokens.map((token) => {
    const parsed = parseCidrEntry(token);
    if (parsed === null) {
      throw new Error(`Invalid trusted proxy IP/CIDR entry: ${token}`);
    }
    return parsed;
  });
  return new TrustedProxyMatcher(entries);
}

let cachedEnvRaw: string | undefined;
let cachedEnvMatcher: TrustedProxyMatcher = DEFAULT_TRUSTED_PROXIES;

export function configuredTrustedProxiesFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): TrustedProxyMatcher {
  const raw = env.HARNESYS_TRUSTED_PROXIES ?? '';
  if (env === process.env && cachedEnvRaw === raw) {
    return cachedEnvMatcher;
  }
  let matcher: TrustedProxyMatcher;
  try {
    matcher = parseTrustedProxies(raw);
  } catch {
    matcher = DEFAULT_TRUSTED_PROXIES;
  }
  if (env === process.env) {
    cachedEnvRaw = raw;
    cachedEnvMatcher = matcher;
  }
  return matcher;
}

export function resolveClientIpFromHeaders(input: ResolveClientIpHeadersInput): string | undefined {
  return (
    input.trustedProxies === undefined
      ? DEFAULT_TRUSTED_PROXIES
      : parseTrustedProxies(input.trustedProxies)
  ).resolveFromHeaders(input);
}

export function resolveClientIp(
  ctx: BrixContext,
  trustedProxies: TrustedProxyMatcher | string = DEFAULT_TRUSTED_PROXIES,
): string | undefined {
  return parseTrustedProxies(trustedProxies).resolveFromContext(ctx);
}
