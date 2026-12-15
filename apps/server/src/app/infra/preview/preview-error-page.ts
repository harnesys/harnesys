import type { PreviewTheme } from './preview-request.ts';

const ERROR_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  'Content-Type': 'text/html; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const ERROR_PAGE_STYLES = `
:root {
  color-scheme: light;
  --bg: #f4f5f6;
  --surface: #ffffff;
  --border: #e4e4e7;
  --text: #18181b;
  --muted: #71717a;
  --button-bg: #18181b;
  --button-text: #fafafa;
  --button-hover: #27272a;
  --button-border: transparent;
  --icon-bg: #f4f4f5;
  --icon-color: #3f3f46;
  --glow-a: rgba(24, 24, 27, 0.06);
  --glow-b: rgba(63, 63, 70, 0.04);
  --shadow: 0 6px 18px -14px rgba(24, 24, 27, 0.18), 0 1px 3px rgba(24, 24, 27, 0.04);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #0f1114;
    --surface: #17191d;
    --border: #2a2d34;
    --text: #f4f4f5;
    --muted: #9b9ea6;
    --button-bg: #23262c;
    --button-text: #f4f4f5;
    --button-hover: #2c3038;
    --button-border: rgba(255, 255, 255, 0.12);
    --icon-bg: #1d2025;
    --icon-color: #d4d4d8;
    --glow-a: rgba(244, 244, 245, 0.05);
    --glow-b: rgba(113, 113, 122, 0.06);
    --shadow: 0 8px 24px -18px rgba(0, 0, 0, 0.45), 0 1px 4px rgba(0, 0, 0, 0.18);
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0f1114;
  --surface: #17191d;
  --border: #2a2d34;
  --text: #f4f4f5;
  --muted: #9b9ea6;
  --button-bg: #23262c;
  --button-text: #f4f4f5;
  --button-hover: #2c3038;
  --button-border: rgba(255, 255, 255, 0.12);
  --icon-bg: #1d2025;
  --icon-color: #d4d4d8;
  --glow-a: rgba(244, 244, 245, 0.05);
  --glow-b: rgba(113, 113, 122, 0.06);
  --shadow: 0 8px 24px -18px rgba(0, 0, 0, 0.45), 0 1px 4px rgba(0, 0, 0, 0.18);
}
:root[data-theme="light"] {
  color-scheme: light;
  --bg: #f4f5f6;
  --surface: #ffffff;
  --border: #e4e4e7;
  --text: #18181b;
  --muted: #71717a;
  --button-bg: #18181b;
  --button-text: #fafafa;
  --button-hover: #27272a;
  --button-border: transparent;
  --icon-bg: #f4f4f5;
  --icon-color: #3f3f46;
  --glow-a: rgba(24, 24, 27, 0.06);
  --glow-b: rgba(63, 63, 70, 0.04);
  --shadow: 0 6px 18px -14px rgba(24, 24, 27, 0.18), 0 1px 3px rgba(24, 24, 27, 0.04);
}
* { box-sizing: border-box; }
html, body { min-height: 100%; }
body {
  margin: 0;
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.5;
  color: var(--text);
  background-color: var(--bg);
  background-image:
    radial-gradient(circle at 50% 0%, var(--glow-a), transparent 55%),
    radial-gradient(circle at 85% 90%, var(--glow-b), transparent 45%);
  -webkit-font-smoothing: antialiased;
}
.card {
  width: 100%;
  max-width: 26rem;
  padding: 2rem 1.75rem 1.5rem;
  text-align: center;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: var(--shadow);
}
.badge {
  width: 48px;
  height: 48px;
  margin: 0 auto 1.1rem;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--icon-color);
  background: var(--icon-bg);
  border: 1px solid var(--border);
  border-radius: 14px;
}
h1 {
  margin: 0 0 0.5rem;
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.detail {
  margin: 0;
  color: var(--muted);
  font-size: 0.875rem;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  margin-top: 1.5rem;
  padding: 0.55rem 1.15rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--button-text);
  text-decoration: none;
  background: var(--button-bg);
  border: 1px solid var(--button-border);
  border-radius: 10px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
}
.button:hover { background: var(--button-hover); }
.button:active { background: var(--button-hover); transform: translateY(1px); }
.button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.4rem;
  margin-top: 1.5rem;
  padding-top: 1rem;
  color: var(--muted);
  font-size: 0.75rem;
  border-top: 1px solid var(--border);
}
@media (max-width: 420px) {
  body { padding: 16px; }
  .card { padding: 1.5rem 1.25rem 1.25rem; border-radius: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .button { transition: none; }
}
`;

const ERROR_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8 20h8"/><path d="M12 16.5V20"/><path d="M4.5 17.5l15-15"/></svg>';

const RETRY_ICON =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>';

export interface PreviewErrorOptions {
  allow?: string;
  retryHref?: string;
  theme?: PreviewTheme;
  port?: number;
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
  const themeAttribute =
    options.theme !== undefined ? ` data-theme="${escapeHtml(options.theme)}"` : '';
  const retry =
    options.retryHref !== undefined
      ? `<a class="button" href="${escapeHtml(options.retryHref)}">${RETRY_ICON}Retry</a>`
      : '';
  const statusHint =
    options.port !== undefined
      ? `<span>Harnesys Preview</span><span>·</span><span>Port ${escapeHtml(String(options.port))}</span>`
      : '<span>Harnesys Preview</span>';
  const html = `<!doctype html><html lang="en"${themeAttribute}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>${ERROR_PAGE_STYLES}</style></head><body><main class="card"><div class="badge" aria-hidden="true">${ERROR_ICON}</div><h1>${escapeHtml(title)}</h1><p class="detail">${escapeHtml(detail)}</p>${retry}<div class="footer">${statusHint}</div></main></body></html>`;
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
