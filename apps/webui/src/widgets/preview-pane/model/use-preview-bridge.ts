import { type RefObject, useEffect, useRef } from 'react';
import {
  type PreviewBridgeEvent,
  type PreviewConsoleLevel,
  type PreviewElementInfo,
  type PreviewLocation,
  parseBridgeMessage,
} from './preview-bridge';

export interface PreviewBridgeHandlers {
  onLocation: (location: PreviewLocation) => void;
  onConsole: (level: PreviewConsoleLevel, args: string[], timestamp: number | null) => void;
  onElement: (element: PreviewElementInfo) => void;
  onEvalResult: (ok: boolean, value: string) => void;
  onInspectorStopped: () => void;
  onNewTab: (url: string) => void;
}

function dispatchBridgeEvent(event: PreviewBridgeEvent, handlers: PreviewBridgeHandlers): void {
  switch (event.type) {
    case 'ready':
    case 'location':
      handlers.onLocation(event.location);
      break;
    case 'console':
      handlers.onConsole(event.level, event.args, event.timestamp);
      break;
    case 'element':
      handlers.onElement(event.element);
      break;
    case 'eval-result':
      handlers.onEvalResult(event.ok, event.value);
      break;
    case 'inspector-stopped':
      handlers.onInspectorStopped();
      break;
    case 'new-tab':
      handlers.onNewTab(event.url);
      break;
  }
}

export function usePreviewBridge(
  iframeRef: RefObject<HTMLIFrameElement | null>,
  handlers: PreviewBridgeHandlers,
): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      const parsed = parseBridgeMessage(event.data);
      if (!parsed) {
        return;
      }
      dispatchBridgeEvent(parsed, handlersRef.current);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [iframeRef]);
}
