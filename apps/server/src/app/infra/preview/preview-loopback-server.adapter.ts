import { Injectable } from '@harnesys/brix';
import type { BunWebSocketData } from 'hono/bun';
import { PreviewLoopbackPort } from '../../domain/preview/preview-loopback.port.ts';
import { PREVIEW_SESSION_TTL_MS } from '../../domain/preview/preview-session.ts';
import { bunWebsocket } from '../ws/bun-websocket.ts';
import { PreviewGateway, type PreviewUpgradeServer } from './preview.gateway.ts';

interface LoopbackListener {
  server: Bun.Server<BunWebSocketData>;
  port: number;
  timer: ReturnType<typeof setTimeout>;
}

@Injectable()
export class PreviewLoopbackServer extends PreviewLoopbackPort {
  private readonly listeners = new Map<string, LoopbackListener>();

  constructor(private readonly gateway: PreviewGateway) {
    super();
  }

  allocate(token: string): number {
    const existing = this.listeners.get(token);
    if (existing) {
      return existing.port;
    }
    const server = Bun.serve<BunWebSocketData>({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (request, bunServer) =>
        this.gateway.handleSessionRequest(request, upgradeServer(bunServer), token),
      websocket: bunWebsocket,
    });
    const port = server.port;
    if (!port) {
      void server.stop(true);
      throw new Error('Preview loopback listener did not bind a port');
    }
    const timer = setTimeout(() => this.release(token), PREVIEW_SESSION_TTL_MS);
    timer.unref();
    this.listeners.set(token, { server, port, timer });
    return port;
  }

  release(token: string): void {
    const listener = this.listeners.get(token);
    if (!listener) {
      return;
    }
    this.listeners.delete(token);
    clearTimeout(listener.timer);
    void listener.server.stop(true);
  }

  onModuleDestroy(): void {
    for (const token of [...this.listeners.keys()]) {
      this.release(token);
    }
  }
}

function upgradeServer(server: Bun.Server<BunWebSocketData>): PreviewUpgradeServer {
  return {
    upgrade: (request, options = {}) => {
      if (options.data === undefined) {
        return false;
      }
      return server.upgrade(request, { ...options, data: options.data });
    },
  };
}
