import { Injectable } from '@harnesys/brix';
import { Hono } from 'hono';
import type { BunWebSocketData } from 'hono/bun';
import type { WSEvents } from 'hono/ws';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import { firstHeaderValue } from '../../domain/preview/preview-url.port.ts';
import { upgradeWebSocket } from '../ws/bun-websocket.ts';
import { isPreviewBridgePath, previewBridgeResponse } from './preview-bridge-response.ts';
import { isWebSocketUpgrade, previewErrorResponse } from './preview-error-page.ts';
import { PreviewExternalProxyServer } from './preview-external-proxy-server.ts';
import { type PreviewHostMatch, PreviewHostResolver } from './preview-host-resolver.ts';
import { PreviewProxyServer } from './preview-proxy-server.ts';
import { PreviewStaticServer } from './preview-static-server.ts';
import { createProxyWebSocketEvents, rejectWebSocketEvents } from './preview-websocket-bridge.ts';

export interface PreviewUpgradeOptions {
  data?: BunWebSocketData;
  headers?: Headers | Record<string, string>;
}

export interface PreviewUpgradeServer {
  upgrade(request: Request, options?: PreviewUpgradeOptions): boolean;
}

interface PreviewWebSocketEnv extends PreviewUpgradeServer {
  previewToken?: string;
}

@Injectable()
export class PreviewGateway {
  private readonly webSocketApp = new Hono<{ Bindings: PreviewWebSocketEnv }>();

  constructor(
    private readonly hosts: PreviewHostResolver,
    private readonly registry: PreviewSessionRegistryPort,
    private readonly staticServer: PreviewStaticServer,
    private readonly proxyServer: PreviewProxyServer,
    private readonly externalProxyServer: PreviewExternalProxyServer,
  ) {
    this.webSocketApp.get(
      '*',
      upgradeWebSocket((c) => this.webSocketEvents(c.req.raw, c.env.previewToken)),
    );
  }

  matchPreviewHost(request: Request): PreviewHostMatch | null {
    return this.hosts.match(request);
  }

  isBlockedOrigin(origin: string | null): boolean {
    return this.hosts.isBlockedOrigin(origin);
  }

  handlePreviewRequest(
    request: Request,
    server: PreviewUpgradeServer | undefined,
    match: PreviewHostMatch,
  ): Promise<Response> {
    return this.handleSessionRequest(request, server, match.token);
  }

  async handleSessionRequest(
    request: Request,
    server: PreviewUpgradeServer | undefined,
    token: string,
  ): Promise<Response> {
    const session = this.registry.findByToken(token);
    if (!session) {
      return previewErrorResponse(
        404,
        'Preview not available',
        'This preview session does not exist or has expired.',
      );
    }
    if (isPreviewBridgePath(new URL(request.url).pathname)) {
      return previewBridgeResponse(request.method);
    }
    if (session.kind === 'static') {
      if (isWebSocketUpgrade(request)) {
        return previewErrorResponse(
          404,
          'Preview resource not found',
          'WebSocket upgrades are not supported for static previews.',
        );
      }
      return this.staticServer.handle(request, session);
    }
    if (session.kind === 'external') {
      if (isWebSocketUpgrade(request)) {
        return previewErrorResponse(
          501,
          'WebSocket unavailable',
          'WebSocket is not available for external previews.',
        );
      }
      return this.externalProxyServer.handleHttp(request, session);
    }
    if (isWebSocketUpgrade(request)) {
      return this.handleWebSocketUpgrade(request, server, token);
    }
    return this.proxyServer.handleHttp(request, session);
  }

  private async handleWebSocketUpgrade(
    request: Request,
    server: PreviewUpgradeServer | undefined,
    token: string,
  ): Promise<Response> {
    if (!server) {
      return previewErrorResponse(
        503,
        'WebSocket unavailable',
        'Preview WebSocket upgrades require the Bun server.',
      );
    }
    const protocol = firstHeaderValue(request.headers.get('sec-websocket-protocol'));
    const env: PreviewWebSocketEnv = {
      previewToken: token,
      upgrade: (upgradeRequest, options = {}) => {
        const headers = new Headers(options.headers);
        if (protocol !== null) {
          headers.set('sec-websocket-protocol', protocol);
        }
        return server.upgrade(upgradeRequest, { ...options, headers });
      },
    };
    return await this.webSocketApp.fetch(request, env);
  }

  private webSocketEvents(request: Request, previewToken?: string): WSEvents {
    const token = previewToken ?? this.hosts.match(request)?.token;
    if (!token) {
      return rejectWebSocketEvents('preview host not found');
    }
    const session = this.registry.findByToken(token);
    if (session?.kind !== 'proxy' || session.port === null) {
      return rejectWebSocketEvents('preview session not found');
    }
    return createProxyWebSocketEvents(request, session.port);
  }
}
