import type { ServerWebSocket } from 'bun';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import {
  isWebsocketUpgrade,
  previewHostOf,
  previewWebSocketHeaders,
  proxyPreviewRequest,
  upstreamWsUrl,
} from './proxy.ts';
import { registerGracefulShutdown } from './shutdown.ts';

interface ProxySocketData {
  upstream: WebSocket | null;
  upstreamUrl: string;
  upstreamHeaders: Record<string, string>;
  protocols: string[];
  pending: Array<string | Buffer>;
}

const config = loadConfig();
const app = createApp(config);
const activeSockets = new Set<ServerWebSocket<ProxySocketData>>();

const server = Bun.serve<ProxySocketData>({
  port: config.port,
  idleTimeout: 255,
  fetch(request, srv) {
    const previewHost = previewHostOf(request, config);
    if (previewHost !== null) {
      if (isWebsocketUpgrade(request)) {
        const selected = selectProtocol(request);
        const upgraded = srv.upgrade(request, {
          ...upgradeProtocolOptions(selected),
          data: {
            upstream: null,
            upstreamUrl: upstreamWsUrl(request.url, config.upstreamOrigin),
            upstreamHeaders: previewWebSocketHeaders(request, previewHost),
            protocols: selected ? [selected] : [],
            pending: [],
          },
        });
        if (!upgraded) {
          return new Response('WebSocket upgrade failed', { status: 400 });
        }
        return;
      }
      return proxyPreviewRequest(request, config, previewHost);
    }
    if (isWebsocketUpgrade(request) && new URL(request.url).pathname.startsWith('/api/')) {
      const upstreamUrl = upstreamWsUrl(request.url, config.upstreamOrigin);
      const selected = selectProtocol(request);
      if (
        srv.upgrade(request, {
          ...upgradeProtocolOptions(selected),
          data: {
            upstream: null,
            upstreamUrl,
            upstreamHeaders: {},
            protocols: selected ? [selected] : [],
            pending: [],
          },
        })
      ) {
        return;
      }
      return new Response('WebSocket upgrade failed', { status: 400 });
    }
    return app.fetch(request);
  },
  websocket: {
    open(ws) {
      activeSockets.add(ws);
      openUpstream(ws);
    },
    message(ws, message) {
      const upstream = ws.data.upstream;
      if (!upstream || upstream.readyState === WebSocket.CONNECTING) {
        ws.data.pending.push(message);
        return;
      }
      if (upstream.readyState !== WebSocket.OPEN) {
        return;
      }
      upstream.send(message);
    },
    close(ws) {
      activeSockets.delete(ws);
      const upstream = ws.data.upstream;
      ws.data.upstream = null;
      ws.data.pending.length = 0;
      if (upstream && upstream.readyState < WebSocket.CLOSING) {
        upstream.close();
      }
    },
  },
});

registerGracefulShutdown(server, {
  onClose: () => {
    for (const ws of [...activeSockets]) {
      activeSockets.delete(ws);
      const upstream = ws.data.upstream;
      ws.data.upstream = null;
      ws.data.pending.length = 0;
      if (upstream && upstream.readyState < WebSocket.CLOSING) {
        upstream.close(1001, 'server shutting down');
      }
      if (ws.readyState < WebSocket.CLOSING) {
        ws.close(1001, 'server shutting down');
      }
    }
  },
});

function selectProtocol(request: Request): string | null {
  const offered =
    request.headers
      .get('sec-websocket-protocol')
      ?.split(',')
      .map((protocol) => protocol.trim())
      .filter((protocol) => protocol !== '') ?? [];
  return offered[0] ?? null;
}

function upgradeProtocolOptions(selected: string | null): { headers?: Record<string, string> } {
  if (selected === null) {
    return {};
  }
  return { headers: { 'sec-websocket-protocol': selected } };
}

function openUpstream(ws: ServerWebSocket<ProxySocketData>): void {
  const options: { headers: Record<string, string>; protocols?: string[] } = {
    headers: ws.data.upstreamHeaders,
  };
  if (ws.data.protocols.length > 0) {
    options.protocols = ws.data.protocols;
  }
  const upstream = new WebSocket(ws.data.upstreamUrl, options);
  ws.data.upstream = upstream;
  upstream.addEventListener('open', () => {
    for (const message of ws.data.pending.splice(0)) {
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(message);
      }
    }
  });
  upstream.addEventListener('message', (event) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(event.data);
    }
  });
  upstream.addEventListener('close', (event) => {
    ws.data.pending.length = 0;
    if (ws.readyState < WebSocket.CLOSING) {
      ws.close(event.code, event.reason);
    }
  });
  upstream.addEventListener('error', () => {
    ws.data.pending.length = 0;
    if (ws.readyState < WebSocket.CLOSING) {
      ws.close(1011, 'upstream error');
    }
  });
}
