import { useEffect, useState } from 'react';
import {
  MCP_APP_RPC_ERRORS,
  type McpAppChatMessageParams,
  type McpAppContextParams,
  mcpAppInitializeResult,
  mcpAppPostTargetOrigin,
  mcpAppRpcError,
  mcpAppRpcResult,
  type parseMcpAppBridgeMessage,
} from './mcp-app-bridge';

export type McpAppToolCallHandler = (
  name: string,
  args: Record<string, unknown>,
) => Promise<unknown> | unknown;
export type McpAppReadResourceHandler = (uri: string) => Promise<unknown> | unknown;
export type McpAppContextHandler = (context: McpAppContextParams) => void;
export type McpAppMessageHandler = (message: McpAppChatMessageParams) => void;
export type McpAppOpenLinkHandler = (url: string) => void;
export type McpAppLogHandler = (level: string, data: unknown) => void;

export interface McpAppHandlers {
  theme: 'light' | 'dark';
  locale?: string;
  minHeight: number;
  maxHeight: number;
  onToolCall?: McpAppToolCallHandler;
  onReadResource?: McpAppReadResourceHandler;
  onContextChange?: McpAppContextHandler;
  onMessage?: McpAppMessageHandler;
  onOpenLink?: McpAppOpenLinkHandler;
  onLog?: McpAppLogHandler;
}

export function readDocumentTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') {
    return 'dark';
  }
  const root = document.documentElement;
  if (root.classList.contains('light')) {
    return 'light';
  }
  if (root.classList.contains('dark')) {
    return 'dark';
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function useDocumentTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState<'light' | 'dark'>(readDocumentTheme);
  useEffect(() => {
    const update = () => {
      setTheme(readDocumentTheme());
    };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    const media =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    media?.addEventListener('change', update);
    update();
    return () => {
      observer.disconnect();
      media?.removeEventListener('change', update);
    };
  }, []);
  return theme;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function clampHeight(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.ceil(value)));
}

export function postToFrame(frame: HTMLIFrameElement | null, message: unknown): void {
  const target = frame?.contentWindow;
  if (!target) {
    return;
  }
  try {
    target.postMessage(message, mcpAppPostTargetOrigin());
  } catch {
    // The frame may have been removed between render and post.
  }
}

export function handleViewRequest(
  frame: HTMLIFrameElement | null,
  parsed: Extract<ReturnType<typeof parseMcpAppBridgeMessage>, { kind: 'request' }>,
  handlers: McpAppHandlers,
): void {
  const respond = (message: unknown) => {
    postToFrame(frame, message);
  };
  if (parsed.method === 'ui/initialize') {
    respond(
      mcpAppRpcResult(
        parsed.id,
        mcpAppInitializeResult({
          theme: handlers.theme,
          ...(handlers.locale === undefined ? {} : { locale: handlers.locale }),
          containerDimensions: {
            maxHeight: handlers.maxHeight,
            maxWidth: 1200,
          },
        }),
      ),
    );
    return;
  }
  if (parsed.method === 'ping') {
    respond(mcpAppRpcResult(parsed.id, {}));
    return;
  }
  if (parsed.method === 'tools/call') {
    const handler = handlers.onToolCall;
    if (!handler) {
      respond(
        mcpAppRpcError(
          parsed.id,
          MCP_APP_RPC_ERRORS.methodNotFound,
          'Tool calls are not available in this host',
        ),
      );
      return;
    }
    void Promise.resolve()
      .then(() => handler(parsed.params.name, parsed.params.arguments))
      .then(
        (result) => {
          respond(mcpAppRpcResult(parsed.id, result));
        },
        (error: unknown) => {
          respond(mcpAppRpcError(parsed.id, MCP_APP_RPC_ERRORS.internalError, messageOf(error)));
        },
      );
    return;
  }
  if (parsed.method === 'resources/read') {
    const handler = handlers.onReadResource;
    if (!handler) {
      respond(
        mcpAppRpcError(
          parsed.id,
          MCP_APP_RPC_ERRORS.methodNotFound,
          'Resource reads are not available in this host',
        ),
      );
      return;
    }
    void Promise.resolve()
      .then(() => handler(parsed.params.uri))
      .then(
        (result) => {
          respond(mcpAppRpcResult(parsed.id, result));
        },
        (error: unknown) => {
          respond(mcpAppRpcError(parsed.id, MCP_APP_RPC_ERRORS.internalError, messageOf(error)));
        },
      );
    return;
  }
  if (parsed.method === 'ui/update-model-context') {
    handlers.onContextChange?.(parsed.params);
    respond(mcpAppRpcResult(parsed.id, {}));
    return;
  }
  if (parsed.method === 'ui/message') {
    handlers.onMessage?.(parsed.params);
    respond(mcpAppRpcResult(parsed.id, {}));
    return;
  }
  if (parsed.method === 'ui/open-link') {
    if (!handlers.onOpenLink) {
      respond(
        mcpAppRpcError(
          parsed.id,
          MCP_APP_RPC_ERRORS.forbidden,
          'Opening links is not allowed in this host',
        ),
      );
      return;
    }
    try {
      handlers.onOpenLink(parsed.params.url);
      respond(mcpAppRpcResult(parsed.id, {}));
    } catch (error) {
      respond(mcpAppRpcError(parsed.id, MCP_APP_RPC_ERRORS.forbidden, messageOf(error)));
    }
  }
}
