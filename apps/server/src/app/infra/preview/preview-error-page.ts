const ERROR_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  'Content-Type': 'text/html; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export interface PreviewErrorOptions {
  allow?: string;
  retryHref?: string;
}

export function previewErrorResponse(
  status: number,
  title: string,
  detail: string,
  options: PreviewErrorOptions = {},
): Response {
  const headers = new Headers(ERROR_HEADERS);
  if (options.allow) {
    headers.set('Allow', options.allow);
  }
  const retry =
    options.retryHref !== undefined
      ? `<p><a href="${escapeHtml(options.retryHref)}">Retry</a></p>`
      : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;margin:4rem auto;max-width:32rem;padding:0 1.5rem;color:#111;background:#fff}h1{font-size:1.25rem}p{color:#555;line-height:1.5}a{color:#0b57d0}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p>${retry}</body></html>`;
  return new Response(html, { status, headers });
}

export function previewNotFoundResponse(): Response {
  return previewErrorResponse(
    404,
    'Preview resource not found',
    'The requested preview resource is not available.',
  );
}

export function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
