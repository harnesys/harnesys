import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import {
  isTrustedMcpAppEvent,
  mcpAppHostContextNotification,
  mcpAppToolInputNotification,
  mcpAppToolResultNotification,
  parseMcpAppBridgeMessage,
} from '../model/mcp-app-bridge';
import { injectHostCspIntoHtml, MCP_APP_FRAME_SANDBOX, type McpAppCsp } from '../model/mcp-app-csp';
import {
  clampHeight,
  handleViewRequest,
  type McpAppContextHandler,
  type McpAppHandlers,
  type McpAppLogHandler,
  type McpAppMessageHandler,
  type McpAppOpenLinkHandler,
  type McpAppReadResourceHandler,
  type McpAppToolCallHandler,
  postToFrame,
  useDocumentTheme,
} from '../model/mcp-app-frame-host';

export interface McpAppFrameProps {
  html: string;
  title: string;
  csp?: McpAppCsp;
  theme?: 'light' | 'dark';
  locale?: string;
  minHeight?: number;
  maxHeight?: number;
  toolInput?: Record<string, unknown>;
  toolResult?: unknown;
  className?: string;
  onToolCall?: McpAppToolCallHandler;
  onReadResource?: McpAppReadResourceHandler;
  onContextChange?: McpAppContextHandler;
  onMessage?: McpAppMessageHandler;
  onOpenLink?: McpAppOpenLinkHandler;
  onLog?: McpAppLogHandler;
}

export function McpAppFrame({
  html,
  title,
  csp,
  theme: themeProp,
  locale,
  minHeight = 96,
  maxHeight = 960,
  toolInput,
  toolResult,
  className,
  onToolCall,
  onReadResource,
  onContextChange,
  onMessage,
  onOpenLink,
  onLog,
}: McpAppFrameProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(minHeight);
  const [ready, setReady] = useState(false);
  const lastThemeRef = useRef<'light' | 'dark' | null>(null);
  const documentTheme = useDocumentTheme();
  const theme = themeProp ?? documentTheme;
  const securedHtml = useMemo(() => injectHostCspIntoHtml(html, csp), [html, csp]);
  const handlersRef = useRef<McpAppHandlers>({
    theme,
    locale,
    minHeight,
    maxHeight,
  });
  handlersRef.current = {
    theme,
    locale,
    minHeight,
    maxHeight,
    onToolCall,
    onReadResource,
    onContextChange,
    onMessage,
    onOpenLink,
    onLog,
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset frame state when the document changes
  useEffect(() => {
    lastThemeRef.current = null;
    setReady(false);
    setHeight(minHeight);
  }, [securedHtml, minHeight]);

  useEffect(() => {
    const onMessageEvent = (event: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || !isTrustedMcpAppEvent(event, frame.contentWindow)) {
        return;
      }
      const parsed = parseMcpAppBridgeMessage(event.data);
      if (!parsed) {
        return;
      }
      if (parsed.kind === 'notification') {
        if (parsed.method === 'ui/notifications/initialized') {
          setReady(true);
        } else if (parsed.method === 'ui/notifications/size-changed') {
          const handlers = handlersRef.current;
          setHeight(clampHeight(parsed.params.height, handlers.minHeight, handlers.maxHeight));
        } else {
          handlersRef.current.onLog?.(parsed.params.level, parsed.params.data);
        }
        return;
      }
      if (parsed.kind === 'request') {
        if (parsed.method === 'ui/initialize') {
          lastThemeRef.current = handlersRef.current.theme;
        }
        handleViewRequest(frame, parsed, handlersRef.current);
      }
    };
    window.addEventListener('message', onMessageEvent);
    return () => {
      window.removeEventListener('message', onMessageEvent);
    };
  }, []);

  useEffect(() => {
    if (!ready || toolInput === undefined) {
      return;
    }
    postToFrame(frameRef.current, mcpAppToolInputNotification(toolInput));
  }, [ready, toolInput]);

  useEffect(() => {
    if (!ready || toolResult === undefined) {
      return;
    }
    postToFrame(frameRef.current, mcpAppToolResultNotification(toolResult));
  }, [ready, toolResult]);

  useEffect(() => {
    if (!ready || lastThemeRef.current === theme) {
      return;
    }
    lastThemeRef.current = theme;
    postToFrame(frameRef.current, mcpAppHostContextNotification({ theme }));
  }, [ready, theme]);

  return (
    <section
      className={cn(
        'overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs',
        className,
      )}
      data-mcp-app-state={ready ? 'ready' : 'loading'}
      data-testid="mcp-app-frame"
    >
      <iframe
        ref={frameRef}
        srcDoc={securedHtml}
        title={title}
        className="block w-full border-0 bg-transparent"
        style={{ height }}
        sandbox={MCP_APP_FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        data-testid="mcp-app-iframe"
      />
    </section>
  );
}
