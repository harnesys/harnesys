import { useQuery } from '@tanstack/react-query';
import { Loader2Icon } from 'lucide-react';
import { type RefObject, useEffect, useRef } from 'react';
import { fetchAddonRoute, orgAddonRouteUrl } from '@/shared/api/addons';
import { apiUrl } from '@/shared/api/client';
import { authenticatedFetch } from '@/shared/api/session';
import { Button } from '@/shared/ui/button';

interface HostRequestBody {
  type?: unknown;
  requestId?: unknown;
  route?: unknown;
  method?: unknown;
  body?: unknown;
}

interface HostResponse {
  type: 'host.response';
  requestId: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

export function isHostRequestAllowed(data: unknown, source: Window | null): boolean {
  return (
    source !== null &&
    typeof data === 'object' &&
    data !== null &&
    (data as HostRequestBody).type === 'host.request' &&
    typeof (data as HostRequestBody).requestId === 'string' &&
    typeof (data as HostRequestBody).route === 'string' &&
    typeof (data as HostRequestBody).method === 'string' &&
    ALLOWED_METHODS.has((data as HostRequestBody).method as string)
  );
}

export async function loadAddonFrameDocument(
  orgId: string,
  addonId: string,
  route: string,
): Promise<string> {
  const url = apiUrl(orgAddonRouteUrl(orgId, addonId, route));
  const response = await authenticatedFetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load add-on view (${String(response.status)})`);
  }
  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) {
    return text;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'string' ? parsed : text;
  } catch {
    return text;
  }
}

export function AddonFrameBridge({
  orgId,
  addonId,
  route,
  height = 320,
}: {
  orgId: string;
  addonId: string;
  route: string;
  height?: number;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  const docQuery = useQuery({
    queryKey: ['addon-frame-document', orgId, addonId, route],
    queryFn: () => loadAddonFrameDocument(orgId, addonId, route),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) {
        return;
      }
      if (!isHostRequestAllowed(event.data, event.source)) {
        return;
      }
      const request = event.data as {
        requestId: string;
        route: string;
        method: string;
        body?: unknown;
      };
      void fetchAddonRoute(
        orgId,
        addonId,
        request.route,
        {},
        {
          method: request.method as 'GET',
          body: request.body,
        },
      )
        .then((result) => {
          respond(frame, { type: 'host.response', requestId: request.requestId, ok: true, result });
        })
        .catch((error: unknown) => {
          respond(frame, {
            type: 'host.response',
            requestId: request.requestId,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
    };
    window.addEventListener('message', listener);
    return () => {
      window.removeEventListener('message', listener);
    };
  }, [addonId, orgId]);

  const errorMessage = formatFrameError(docQuery.isError, docQuery.error);

  return (
    <AddonFrameSurface
      frameRef={frameRef}
      addonId={addonId}
      height={height}
      html={docQuery.data ?? null}
      error={errorMessage}
      onRetry={() => void docQuery.refetch()}
    />
  );
}

function formatFrameError(isError: boolean, error: unknown): string | null {
  if (!isError) {
    return null;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Failed to load add-on view';
}

export function AddonFrameSurface({
  frameRef,
  addonId,
  height = 320,
  html,
  error,
  onRetry,
}: {
  frameRef?: RefObject<HTMLIFrameElement | null>;
  addonId: string;
  height?: number;
  html: string | null;
  error: string | null;
  onRetry: () => void;
}) {
  if (error !== null) {
    return (
      <div
        className="flex w-full flex-col items-center justify-center gap-3 rounded-md border bg-background px-4 text-center text-muted-foreground text-sm"
        style={{ height }}
        data-testid={`addon-frame-error-${addonId}`}
      >
        <p>{error}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          data-testid={`addon-frame-retry-${addonId}`}
        >
          Retry
        </Button>
      </div>
    );
  }

  if (html === null) {
    return (
      <div
        className="flex w-full items-center justify-center rounded-md border bg-background text-muted-foreground"
        style={{ height }}
        data-testid={`addon-frame-loading-${addonId}`}
      >
        <Loader2Icon className="size-4 animate-spin" />
      </div>
    );
  }

  return (
    <iframe
      ref={frameRef}
      srcDoc={html}
      sandbox="allow-scripts"
      title={`${addonId} embedded view`}
      className="w-full rounded-md border bg-background"
      style={{ height }}
      data-testid={`addon-frame-${addonId}`}
    />
  );
}

function respond(frame: HTMLIFrameElement, response: HostResponse): void {
  frame.contentWindow?.postMessage(response, '*');
}
