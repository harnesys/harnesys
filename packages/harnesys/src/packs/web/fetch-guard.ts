import { lookup as dnsLookup } from 'node:dns/promises';

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export type HostLookup = (hostname: string) => Promise<readonly string[]>;

export async function defaultHostLookup(hostname: string): Promise<readonly string[]> {
  const records = await dnsLookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

export function assertHttpUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`http: invalid URL: ${url}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`http: only http/https URLs are allowed, got ${parsed.protocol}`);
  }
  return parsed;
}

function stripHostBrackets(hostname: string): string {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  const unbracketed = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  const zoneIndex = unbracketed.indexOf('%');
  return zoneIndex === -1 ? unbracketed : unbracketed.slice(0, zoneIndex);
}

function isIpLiteral(host: string): boolean {
  return IPV4_RE.test(host) || host.includes(':');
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

function v4FromHexTail(expanded: string): string {
  const tail = expanded.slice(-8);
  const bytes = [0, 2, 4, 6].map((offset) => Number.parseInt(tail.slice(offset, offset + 2), 16));
  return bytes.join('.');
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
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) {
    return null;
  }
  return groups
    .map((group) => group.padStart(4, '0'))
    .join('')
    .toLowerCase();
}

export function isPrivateIpAddress(ip: string): boolean {
  const value = stripHostBrackets(ip);
  const v4 = value.match(IPV4_RE);
  if (v4 !== null) {
    const octets = v4.slice(1).map((part) => Number.parseInt(part, 10));
    return octets.some((octet) => octet > 255) || isPrivateV4(octets);
  }
  const expanded = expandIpv6(value);
  if (expanded === null) {
    return true;
  }
  if (
    expanded === '00000000000000000000000000000000' ||
    expanded === '00000000000000000000000000000001'
  ) {
    return true;
  }
  if (
    expanded.startsWith('00000000000000000000ffff') ||
    expanded.startsWith('0064ff9b0000000000000000')
  ) {
    return isPrivateIpAddress(v4FromHexTail(expanded));
  }
  const firstByte = expanded.slice(0, 2);
  const secondByte = Number.parseInt(expanded.slice(2, 4), 16);
  return (
    firstByte === 'fc' ||
    firstByte === 'fd' ||
    firstByte === 'ff' ||
    (firstByte === 'fe' && (secondByte & 0xc0) === 0x80)
  );
}

export async function assertPublicHost(url: URL, lookup: HostLookup): Promise<void> {
  const host = stripHostBrackets(url.hostname);
  if (host.length === 0 || host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error(`http: private or loopback host is blocked: ${url.hostname}`);
  }
  if (isIpLiteral(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error(`http: private or loopback IP is blocked: ${url.hostname}`);
    }
    return;
  }
  let addresses: readonly string[];
  try {
    addresses = await lookup(host);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`http: DNS lookup failed for ${url.hostname}: ${detail}`);
  }
  if (addresses.length === 0) {
    throw new Error(`http: DNS lookup returned no addresses for ${url.hostname}`);
  }
  for (const address of addresses) {
    if (isPrivateIpAddress(address)) {
      throw new Error(`http: private or loopback IP is blocked: ${url.hostname} (${address})`);
    }
  }
}

export function stripHeaders(
  headers: Record<string, string>,
  blocked: ReadonlySet<string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!blocked.has(key.toLowerCase())) {
      out[key] = value;
    }
  }
  return out;
}

export async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`http: response body exceeds ${maxBytes} bytes`);
    }
  }
  if (response.body === null) {
    return '';
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value === undefined) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`http: response body exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}
