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

export function loopbackOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function upstreamHost(port: number): string {
  return `127.0.0.1:${port}`;
}

export function rewriteUpstreamHeaders(headers: Headers, port: number): Headers {
  const outgoing = new Headers(headers);
  stripHopByHopHeaders(outgoing);
  outgoing.delete('x-forwarded-host');
  outgoing.delete('x-forwarded-proto');
  outgoing.delete('forwarded');
  outgoing.delete('host');
  outgoing.set('host', upstreamHost(port));
  if (headers.has('origin')) {
    outgoing.set('origin', loopbackOrigin(port));
  }
  const referer = headers.get('referer');
  if (referer !== null) {
    outgoing.set('referer', upstreamReferer(referer, loopbackOrigin(port)));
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
