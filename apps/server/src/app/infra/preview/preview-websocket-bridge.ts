import type { WSContext, WSEvents } from 'hono/ws';
import { buildWebSocketUpstreamHeaders } from './preview-proxy-server.ts';

export function createProxyWebSocketEvents(request: Request, port: number): WSEvents {
  const incomingUrl = new URL(request.url);
  const upstreamUrl = `ws://127.0.0.1:${port}${incomingUrl.pathname}${incomingUrl.search}`;
  const protocols = parseProtocols(request.headers.get('sec-websocket-protocol')).slice(0, 1);
  const headers = buildWebSocketUpstreamHeaders(request.headers, port);
  let upstream: WebSocket | null = null;
  let downstream: WSContext | null = null;
  let upstreamOpen = false;
  let downstreamClosed = false;
  const queue: Array<string | ArrayBuffer> = [];

  const closeDownstream = (code?: number, reason?: string): void => {
    queue.length = 0;
    if (!downstream || downstreamClosed || downstream.readyState !== 1) {
      return;
    }
    downstreamClosed = true;
    if (code !== undefined && isSendableCloseCode(code)) {
      downstream.close(code, reason);
    } else {
      downstream.close();
    }
  };

  const openUpstream = (): void => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(upstreamUrl, {
        headers,
        ...(protocols.length > 0 ? { protocols } : {}),
      });
    } catch {
      closeDownstream(1011, `dev server unavailable on port ${port}`);
      return;
    }
    upstream = socket;
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('open', () => {
      upstreamOpen = true;
      for (const message of queue.splice(0)) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(message);
        }
      }
    });
    socket.addEventListener('message', (event) => {
      if (!downstream || downstreamClosed || downstream.readyState !== 1) {
        return;
      }
      forwardToClient(downstream, event.data);
    });
    socket.addEventListener('close', (event) => {
      upstream = null;
      upstreamOpen = false;
      closeDownstream(event.code, event.reason);
    });
    socket.addEventListener('error', () => {
      closeDownstream(1011, `dev server unavailable on port ${port}`);
    });
  };

  return {
    onOpen: (_evt, ws) => {
      downstream = ws;
      openUpstream();
    },
    onMessage: (evt) => {
      if (upstream && upstreamOpen && upstream.readyState === WebSocket.OPEN) {
        sendToUpstream(upstream, evt.data);
        return;
      }
      if (typeof evt.data === 'string' || evt.data instanceof ArrayBuffer) {
        queue.push(evt.data);
      }
    },
    onClose: (evt) => {
      const socket = upstream;
      upstream = null;
      upstreamOpen = false;
      queue.length = 0;
      if (!socket || socket.readyState >= WebSocket.CLOSING) {
        return;
      }
      if (isSendableCloseCode(evt.code)) {
        socket.close(evt.code, evt.reason);
      } else {
        socket.close();
      }
    },
  };
}

export function rejectWebSocketEvents(reason: string): WSEvents {
  return {
    onOpen: (_evt, ws) => {
      ws.close(1008, reason);
    },
  };
}

function parseProtocols(header: string | null): string[] {
  if (!header) {
    return [];
  }
  return header
    .split(',')
    .map((protocol) => protocol.trim())
    .filter((protocol) => protocol !== '');
}

function forwardToClient(client: WSContext, data: unknown): void {
  if (typeof data === 'string' || data instanceof ArrayBuffer) {
    client.send(data);
    return;
  }
  if (ArrayBuffer.isView(data)) {
    const copy = new Uint8Array(data.byteLength);
    copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    client.send(copy);
    return;
  }
  if (data instanceof Blob) {
    void data.arrayBuffer().then((buffer) => {
      if (client.readyState === 1) {
        client.send(buffer);
      }
    });
  }
}

function sendToUpstream(socket: WebSocket, data: unknown): void {
  if (typeof data === 'string' || data instanceof ArrayBuffer || data instanceof Blob) {
    socket.send(data);
    return;
  }
  if (ArrayBuffer.isView(data)) {
    const copy = new Uint8Array(data.byteLength);
    copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    socket.send(copy);
  }
}

function isSendableCloseCode(code: number): boolean {
  return (
    (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) ||
    (code >= 3000 && code <= 4999)
  );
}
