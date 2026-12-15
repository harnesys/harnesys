import {
  PREVIEW_BRIDGE_SCRIPT,
  PREVIEW_BRIDGE_SCRIPT_PATH,
  PREVIEW_BRIDGE_SCRIPT_TAG,
} from './preview-bridge-script.ts';

const BRIDGE_HEADERS = {
  'Content-Type': 'application/javascript; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export function isPreviewBridgePath(pathname: string): boolean {
  return pathname === PREVIEW_BRIDGE_SCRIPT_PATH;
}

export function previewBridgeResponse(method: string): Response {
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { ...BRIDGE_HEADERS, Allow: 'GET, HEAD' },
    });
  }
  return new Response(method === 'HEAD' ? null : PREVIEW_BRIDGE_SCRIPT, {
    status: 200,
    headers: {
      ...BRIDGE_HEADERS,
      'Content-Length': String(new TextEncoder().encode(PREVIEW_BRIDGE_SCRIPT).byteLength),
    },
  });
}

export function injectPreviewBridge(html: string): string {
  if (html.includes(PREVIEW_BRIDGE_SCRIPT_PATH)) {
    return html;
  }
  const closingHead = /<\/head\s*>/i.exec(html);
  if (closingHead) {
    return `${html.slice(0, closingHead.index)}${PREVIEW_BRIDGE_SCRIPT_TAG}${html.slice(closingHead.index)}`;
  }
  const openingHead = /<head\b[^>]*>/i.exec(html);
  if (openingHead) {
    const insertAt = openingHead.index + openingHead[0].length;
    return `${html.slice(0, insertAt)}${PREVIEW_BRIDGE_SCRIPT_TAG}${html.slice(insertAt)}`;
  }
  return `${PREVIEW_BRIDGE_SCRIPT_TAG}${html}`;
}
