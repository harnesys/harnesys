import type { ProxyHttpResult } from '../../domain/fleet/fleet-hub.port.ts';

export function readDockerAvailable(value: unknown): boolean | null | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

export function readOsSandboxAvailable(value: unknown): boolean | null | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

export function readProxyResult(value: unknown): ProxyHttpResult | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.status !== 'number' || typeof record.body !== 'string') {
    return null;
  }
  return {
    status: record.status,
    body: record.body,
    contentType: typeof record.contentType === 'string' ? record.contentType : null,
    headers: readProxyHeaders(record.headers),
  };
}

function readProxyHeaders(value: unknown): Record<string, string> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const out: Record<string, string> = {};
  for (const [name, header] of Object.entries(value as Record<string, unknown>)) {
    if (typeof header === 'string' && Object.keys(out).length < 20) {
      out[name] = header;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}
