const HOP_BY_HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'trailers',
  'transfer-encoding',
  'upgrade',
];

const LOOPBACK_HOSTS = ['127.0.0.1', '[::1]'];
const PREVIEW_THEME_QUERY_PARAM = '__preview_theme';

export type PreviewTheme = 'dark' | 'light';

export interface LoopbackTarget {
  host: string;
  port: number;
  origin: string;
}

export function loopbackTargets(port: number): LoopbackTarget[] {
  return LOOPBACK_HOSTS.map((host) => ({
    host,
    port,
    origin: `http://${host}:${port}`,
  }));
}

export function loopbackWebSocketUrl(target: LoopbackTarget, pathAndQuery: string): string {
  return `ws://${target.host}:${target.port}${stripPreviewHostQuery(pathAndQuery)}`;
}

export function previewThemeFromUrl(url: URL): PreviewTheme | undefined {
  const value = url.searchParams.get(PREVIEW_THEME_QUERY_PARAM);
  return value === 'dark' || value === 'light' ? value : undefined;
}

export function stripPreviewHostQuery(pathAndQuery: string): string {
  const queryStart = pathAndQuery.indexOf('?');
  if (queryStart === -1) {
    return pathAndQuery;
  }
  const path = pathAndQuery.slice(0, queryStart);
  const query = pathAndQuery.slice(queryStart + 1);
  const kept = query.split('&').filter((part) => part !== '' && !isPreviewThemeParam(part));
  return kept.length > 0 ? `${path}?${kept.join('&')}` : path;
}

function isPreviewThemeParam(part: string): boolean {
  const equalsIndex = part.indexOf('=');
  const rawKey = equalsIndex === -1 ? part : part.slice(0, equalsIndex);
  try {
    return decodeURIComponent(rawKey.replaceAll('+', ' ')) === PREVIEW_THEME_QUERY_PARAM;
  } catch {
    return rawKey === PREVIEW_THEME_QUERY_PARAM;
  }
}

export function stripHopByHopHeaders(headers: Headers): void {
  const connection = headers.get('connection');
  if (connection) {
    for (const token of connection.split(',')) {
      const name = token.trim().toLowerCase();
      if (name) {
        headers.delete(name);
      }
    }
  }
  for (const name of HOP_BY_HOP_HEADERS) {
    headers.delete(name);
  }
}

function upstreamHost(target: LoopbackTarget): string {
  return `${target.host}:${target.port}`;
}

export function rewriteUpstreamHeaders(headers: Headers, target: LoopbackTarget): Headers {
  const outgoing = new Headers(headers);
  stripHopByHopHeaders(outgoing);
  outgoing.delete('x-forwarded-host');
  outgoing.delete('x-forwarded-proto');
  outgoing.delete('forwarded');
  outgoing.delete('host');
  outgoing.set('host', upstreamHost(target));
  if (headers.has('origin')) {
    outgoing.set('origin', target.origin);
  }
  const referer = headers.get('referer');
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
