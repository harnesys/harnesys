export type NetHostEffect = 'allow' | 'deny';
export type NetHostDecision = 'allow' | 'deny' | 'ask' | 'pass';

const HOSTNAME_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function normalizeNetHost(raw: string): string {
  const lower = raw.trim().toLowerCase().replace(/\.$/, '');
  const unbracketed = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  const zoneIndex = unbracketed.indexOf('%');
  return zoneIndex === -1 ? unbracketed : unbracketed.slice(0, zoneIndex);
}

export function hostnameFromUrl(raw: string): string | undefined {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    const host = normalizeNetHost(parsed.hostname);
    return host.length === 0 ? undefined : host;
  } catch {
    return undefined;
  }
}

export function netHostPatternIssue(pattern: string): string | undefined {
  const trimmed = normalizeNetHost(pattern);
  if (trimmed.length === 0) {
    return 'Network host must not be empty';
  }
  if (trimmed.includes('://') || trimmed.includes('/') || trimmed.includes(' ')) {
    return 'Use a hostname, *.example.com, IP, or * — not a URL';
  }
  if (trimmed === '*') {
    return undefined;
  }
  if (trimmed.startsWith('*.')) {
    return isHostname(trimmed.slice(2))
      ? undefined
      : 'Wildcard must be *.domain (for example *.github.com)';
  }
  if (isHostname(trimmed) || isIpv4(trimmed) || trimmed.includes(':')) {
    return undefined;
  }
  return 'Use a hostname, *.example.com, IP, or *';
}

export function matchNetHostPattern(host: string, pattern: string): boolean {
  const normalizedHost = normalizeNetHost(host);
  const normalizedPattern = normalizeNetHost(pattern);
  if (normalizedHost.length === 0 || normalizedPattern.length === 0) {
    return false;
  }
  if (normalizedPattern === '*') {
    return true;
  }
  if (normalizedPattern.startsWith('*.')) {
    const suffix = normalizedPattern.slice(2);
    return normalizedHost === suffix || normalizedHost.endsWith(`.${suffix}`);
  }
  return normalizedHost === normalizedPattern;
}

export function netHostDecision(input: {
  host: string;
  rules: readonly { pattern: string; effect: NetHostEffect }[];
  allowlistForced: boolean;
}): NetHostDecision {
  const matching = input.rules.filter((rule) => matchNetHostPattern(input.host, rule.pattern));
  if (matching.some((rule) => rule.effect === 'deny')) {
    return 'deny';
  }
  if (matching.some((rule) => rule.effect === 'allow')) {
    return 'allow';
  }
  if (input.allowlistForced || input.rules.some((rule) => rule.effect === 'allow')) {
    return 'ask';
  }
  return 'pass';
}

function isHostname(value: string): boolean {
  return value.length > 0 && value.length <= 253 && HOSTNAME_RE.test(value);
}

function isIpv4(value: string): boolean {
  const match = IPV4_RE.exec(value);
  if (match === null) {
    return false;
  }
  return match.slice(1).every((octet) => {
    const n = Number(octet);
    return n >= 0 && n <= 255;
  });
}
