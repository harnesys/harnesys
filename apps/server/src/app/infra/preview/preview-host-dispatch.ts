import type { PreviewGateway, PreviewUpgradeServer } from './preview.gateway.ts';

type PreviewHostFetch = (
  request: Request,
  env?: unknown,
  executionCtx?: unknown,
) => Response | Promise<Response>;

interface PreviewHostTarget {
  fetch: unknown;
}

const FORBIDDEN_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'text/plain; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
};

export function installPreviewHostDispatch(
  target: PreviewHostTarget,
  gateway: PreviewGateway,
): void {
  const originalFetch = target.fetch;
  if (!isFetchFunction(originalFetch)) {
    throw new Error('Preview host dispatch requires a fetch function');
  }
  target.fetch = (request: Request, env?: unknown, executionCtx?: unknown) => {
    const match = gateway.matchPreviewHost(request);
    if (match !== null) {
      return gateway.handlePreviewRequest(request, isUpgradeServer(env) ? env : undefined, match);
    }
    if (gateway.isBlockedOrigin(request.headers.get('origin'))) {
      return new Response('Forbidden', { status: 403, headers: FORBIDDEN_HEADERS });
    }
    return originalFetch(request, env, executionCtx);
  };
}

function isFetchFunction(value: unknown): value is PreviewHostFetch {
  return typeof value === 'function';
}

function isUpgradeServer(value: unknown): value is PreviewUpgradeServer {
  return (
    typeof value === 'object' &&
    value !== null &&
    'upgrade' in value &&
    typeof (value as { upgrade?: unknown }).upgrade === 'function'
  );
}
