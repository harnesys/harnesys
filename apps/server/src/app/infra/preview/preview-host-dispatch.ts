import type { PreviewGateway, PreviewUpgradeServer } from './preview.gateway.ts';

type FetchFunction = (request: Request, ...rest: unknown[]) => Response | Promise<Response>;

interface FetchTarget {
  fetch: unknown;
}

const FORBIDDEN_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'text/plain; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
};

export function installPreviewHostDispatch(target: object, gateway: PreviewGateway): void {
  const fetchTarget = target as FetchTarget;
  const original = fetchTarget.fetch;
  if (typeof original !== 'function') {
    throw new Error('Preview host dispatch requires a fetch function');
  }
  const originalFetch = original as FetchFunction;
  fetchTarget.fetch = (request: Request, ...rest: unknown[]) => {
    const match = gateway.matchPreviewHost(request);
    if (match !== null) {
      const server = rest[0];
      return gateway.handlePreviewRequest(
        request,
        isUpgradeServer(server) ? server : undefined,
        match,
      );
    }
    if (gateway.isBlockedOrigin(request.headers.get('origin'))) {
      return new Response('Forbidden', { status: 403, headers: FORBIDDEN_HEADERS });
    }
    return originalFetch(request, ...rest);
  };
}

function isUpgradeServer(value: unknown): value is PreviewUpgradeServer {
  return (
    typeof value === 'object' &&
    value !== null &&
    'upgrade' in value &&
    typeof (value as { upgrade?: unknown }).upgrade === 'function'
  );
}
