import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearAccess, setAccess } from '@/shared/api/session';
import { AddonFrameBridge, AddonFrameSurface, loadAddonFrameDocument } from './frame-bridge';

function stubFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

describe('AddonFrameBridge authenticated srcDoc rendering', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearAccess();
  });

  test('loadAddonFrameDocument fetches add-on HTML via authenticatedFetch with Bearer token', async () => {
    setAccess('test-bearer-token');
    const seenHeaders: string[] = [];
    globalThis.fetch = stubFetch((_input, init) => {
      const headers = new Headers(init?.headers);
      seenHeaders.push(headers.get('authorization') ?? '');
      return Promise.resolve(
        new Response('<html><body>Hello add-on</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    });

    const html = await loadAddonFrameDocument('org-1', 'harnesys.demo', '/panel');
    expect(html).toContain('Hello add-on');
    expect(seenHeaders).toEqual(['Bearer test-bearer-token']);
  });

  test('renders sandboxed iframe with srcDoc and without src or allow-same-origin', () => {
    const client = new QueryClient();
    client.setQueryData(
      ['addon-frame-document', 'org-1', 'harnesys.demo', '/panel'],
      '<html><body>Sandboxed</body></html>',
    );
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AddonFrameBridge orgId="org-1" addonId="harnesys.demo" route="/panel" />
      </QueryClientProvider>,
    );

    expect(markup).toContain('sandbox="allow-scripts"');
    expect(markup).toContain('srcDoc=');
    expect(markup).not.toContain(' src=');
    expect(markup).not.toContain('allow-same-origin');
  });

  test('renders error state with Retry button when add-on document fetch fails', () => {
    const markup = renderToStaticMarkup(
      <AddonFrameSurface
        addonId="harnesys.demo"
        html={null}
        error="502 Bad Gateway"
        onRetry={() => {}}
      />,
    );

    expect(markup).toContain('addon-frame-error-harnesys.demo');
    expect(markup).toContain('502 Bad Gateway');
    expect(markup).toContain('addon-frame-retry-harnesys.demo');
  });
});
