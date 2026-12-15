import { useEffect, useRef, useState } from 'react';
import { type IdeTab, useIdeStore } from '@/features/ide';
import { type PreviewLocation, postToPreview } from './preview-bridge';
import {
  createPreviewHistory,
  normalizePreviewPath,
  PREVIEW_ADDRESS_ERROR,
  parsePreviewAddress,
  previewAddressTarget,
  previewHistoryPath,
  pushPreviewHistory,
  resolveDisplayAddress,
  resolvePreviewUrl,
  stepPreviewHistory,
  stripPreviewThemeFromPath,
} from './preview-navigation';

export function usePreviewBrowser({
  tab,
  sessionId,
  sessionUrl,
  validPort,
  sessionPath,
  addressOrigin,
}: {
  tab: IdeTab;
  sessionId: string | null;
  sessionUrl: string;
  validPort: number | null;
  sessionPath?: string | null;
  addressOrigin?: string | null;
}) {
  const formatAddress = (path: string) => resolveDisplayAddress(addressOrigin, path);
  const initialPath = normalizePreviewPath(tab.previewPath ?? sessionPath ?? '/');
  const [frameKey, setFrameKey] = useState(0);
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [history, setHistory] = useState(() => createPreviewHistory(initialPath));
  const [addressValue, setAddressValue] = useState(() => formatAddress(initialPath));
  const [addressError, setAddressError] = useState<string | null>(null);
  const [inspectorActive, setInspectorActive] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!sessionUrl || sessionId === null) {
      return;
    }
    const latest = useIdeStore.getState().workspace.tabs.find((item) => item.id === tab.id);
    const path = normalizePreviewPath(latest?.previewPath ?? sessionPath ?? '/');
    setHistory(createPreviewHistory(path));
    setAddressValue(resolveDisplayAddress(addressOrigin, path));
    setAddressError(null);
    setFrameSrc(resolvePreviewUrl(sessionUrl, path));
    setFrameKey(0);
    setInspectorActive(false);
  }, [sessionId, sessionUrl, sessionPath, tab.id, addressOrigin]);

  const loadPath = (rawPath: string) => {
    if (!sessionUrl) {
      return;
    }
    const path = normalizePreviewPath(rawPath);
    setFrameSrc(resolvePreviewUrl(sessionUrl, path));
    setFrameKey((key) => key + 1);
    setAddressValue(formatAddress(path));
    setAddressError(null);
    setInspectorActive(false);
    useIdeStore.getState().setPreviewLocation(tab.id, path, '');
  };

  const setAddress = (value: string) => {
    setAddressValue(value);
    if (addressError) {
      setAddressError(null);
    }
  };

  const submitAddress = (raw: string, newTab: boolean) => {
    if (!sessionUrl) {
      return;
    }
    const parsed = parsePreviewAddress(raw, sessionUrl, addressOrigin);
    if (parsed.kind === 'invalid') {
      setAddressError(PREVIEW_ADDRESS_ERROR);
      return;
    }
    setAddressError(null);
    if (newTab || parsed.kind === 'external') {
      const target = previewAddressTarget(parsed, validPort);
      if (target) {
        useIdeStore.getState().openPreview(tab.projectId, target);
      }
      return;
    }
    if (parsed.kind === 'port') {
      useIdeStore.getState().setPreviewPort(tab.id, parsed.port);
      useIdeStore.getState().setPreviewLocation(tab.id, parsed.path);
      setAddressValue(formatAddress(parsed.path));
      return;
    }
    setHistory(pushPreviewHistory(history, parsed.path));
    loadPath(parsed.path);
  };

  const handleLocation = (location: PreviewLocation) => {
    const nextPath = stripPreviewThemeFromPath(location.path);
    setHistory((previous) => pushPreviewHistory(previous, nextPath));
    setAddressValue(formatAddress(nextPath));
    setAddressError(null);
    useIdeStore.getState().setPreviewLocation(tab.id, nextPath, location.title);
  };

  const goBack = () => {
    if (history.index <= 0) {
      return;
    }
    const next = stepPreviewHistory(history, -1);
    setHistory(next);
    loadPath(previewHistoryPath(next));
  };

  const goForward = () => {
    if (history.index >= history.paths.length - 1) {
      return;
    }
    const next = stepPreviewHistory(history, 1);
    setHistory(next);
    loadPath(previewHistoryPath(next));
  };

  const reloadPreview = () => {
    if (!sessionUrl) {
      return;
    }
    setAddressValue(formatAddress(previewHistoryPath(history)));
    setFrameSrc(resolvePreviewUrl(sessionUrl, previewHistoryPath(history)));
    setFrameKey((key) => key + 1);
    setInspectorActive(false);
  };

  const toggleInspector = () => {
    if (!sessionUrl) {
      return;
    }
    const next = !inspectorActive;
    setInspectorActive(next);
    postToPreview(iframeRef.current, sessionUrl, {
      action: next ? 'inspector-start' : 'inspector-stop',
    });
  };

  const stopInspector = () => {
    setInspectorActive(false);
    postToPreview(iframeRef.current, sessionUrl, { action: 'inspector-stop' });
  };

  const resetFrame = () => {
    setFrameKey(0);
    setFrameSrc(null);
    setInspectorActive(false);
  };

  const currentPath = previewHistoryPath(history);
  return {
    iframeRef,
    frameKey,
    frameUrl: frameSrc ?? resolvePreviewUrl(sessionUrl, currentPath),
    currentPageUrl: resolvePreviewUrl(sessionUrl, currentPath),
    currentPath,
    history,
    addressValue,
    addressError,
    inspectorActive,
    setAddress,
    submitAddress,
    handleLocation,
    goBack,
    goForward,
    reloadPreview,
    toggleInspector,
    stopInspector,
    resetInspector: () => setInspectorActive(false),
    resetFrame,
  };
}
