import type { WSContext, WSEvents } from 'hono/ws';
import { buildWebSocketUpstreamHeaders } from './preview-proxy-server.ts';
import { loopbackTargets, loopbackWebSocketUrl } from './preview-request.ts';

export function createProxyWebSocketEvents(request: Request, port: number): WSEvents {
  const incomingUrl = new URL(request.url);
  const pathAndQuery = `${incomingUrl.pathname}${incomingUrl.search}`;
  const protocols = parseProtocols(request.headers.get('sec-websocket-protocol')).slice(0, 1);
  const targets = loopbackTargets(port);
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

  function retryOrFail(targetIndex: number): void {
    const nextTarget = targets[targetIndex + 1];
    if (nextTarget) {
      openUpstream(targetIndex + 1);
      return;
    }
    closeDownstream(1011, `dev server unavailable on port ${port}`);
  }

  function openUpstream(targetIndex: number): void {
    const target = targets[targetIndex];
    if (!target) {
      closeDownstream(1011, `dev server unavailable on port ${port}`);
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(loopbackWebSocketUrl(target, pathAndQuery), {
        headers: buildWebSocketUpstreamHeaders(request.headers, target),
        ...(protocols.length > 0 ? { protocols } : {}),
      });
    } catch {
      retryOrFail(targetIndex);
      return;
    }
    upstream = socket;
    socket.binaryType = 'arraybuffer';
    let opened = false;
    let failedBeforeOpen = false;

    const failBeforeOpen = (): void => {
      if (failedBeforeOpen) {
        return;
      }
      failedBeforeOpen = true;
      if (upstream === socket) {
        upstream = null;
        upstreamOpen = false;
      }
      retryOrFail(targetIndex);
    };

    socket.addEventListener('open', () => {
      if (failedBeforeOpen || downstreamClosed || upstream !== socket) {
        return;
      }
      opened = true;
      upstreamOpen = true;
      for (const message of queue.splice(0)) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(message);
        }
      }
    });
    socket.addEventListener('message', (event) => {
      if (upstream !== socket || !downstream || downstreamClosed || downstream.readyState !== 1) {
        return;
      }
      forwardToClient(downstream, event.data);
    });
    socket.addEventListener('close', (event) => {
      if (!opened) {
        failBeforeOpen();
        return;
      }
      if (upstream === socket) {
        upstream = null;
        upstreamOpen = false;
      }
      closeDownstream(event.code, event.reason);
    });
    socket.addEventListener('error', () => {
      if (!opened) {
        failBeforeOpen();
        return;
      }
      closeDownstream(1011, `dev server unavailable on port ${port}`);
    });
  }

  return {
    onOpen: (_evt, ws) => {
      downstream = ws;
      openUpstream(0);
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
