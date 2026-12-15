import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import {
  type IdeTab,
  isValidPreviewPort,
  PREVIEW_PORT_MAX,
  PREVIEW_PORT_MIN,
  useIdeStore,
} from '@/features/ide';
import { openSupportUrl } from '@/features/support/model/support-links';
import { deletePreview, previewPortsQuery, previewPortsQueryKey } from '@/shared/api/previews';
import { insertIntoComposer } from '@/shared/lib/composer-insert';
import { usePreviewTheme, withPreviewTheme } from '@/shared/ui/preview-theme';
import {
  type PreviewViewport,
  PreviewViewportCanvas,
  previewViewportFrameClassName,
  previewViewportSize,
} from '@/shared/ui/preview-viewport';
import { toast } from '@/shared/ui/toast';
import { postToPreview } from '../model/preview-bridge';
import { usePreviewConsoleStore } from '../model/preview-console.store';
import {
  previewElementInsertPayload,
  previewInsertTargetName,
} from '../model/preview-element-insert';
import {
  externalPreviewErrorMessage,
  previewExternalQueryKey,
  usePreviewExternalOpen,
  usePreviewExternalProxy,
} from '../model/preview-external';
import {
  PREVIEW_ADDRESS_ERROR,
  parsePreviewAddress,
  previewAddressTarget,
  previewOriginOf,
} from '../model/preview-navigation';
import { previewProxyQueryKey, usePreviewProxy } from '../model/preview-proxy';
import { usePreviewBridge } from '../model/use-preview-bridge';
import { usePreviewBrowser } from '../model/use-preview-browser';
import { usePreviewInsertTarget } from '../model/use-preview-insert-target';
import { PreviewBrowserToolbar } from './preview-browser-toolbar';
import { PreviewInsertTargetControl } from './preview-insert-target-control';
import { PreviewPortForm } from './preview-port-form';
import {
  PreviewErrorPane,
  PreviewFormPane,
  PreviewLoading,
  PreviewPane,
  PreviewStatusBar,
} from './preview-tab-states';

function previewErrorMessage(error: Error, port: number | null): string {
  const reason = error.message.trim();
  const hint =
    port !== null
      ? `Check that your dev server is running on port ${port}, then try again.`
      : 'Check your dev server, then try again.';
  return reason ? `${reason} ${hint}` : hint;
}

export function PreviewTabContent({ tab, orgId }: { tab: IdeTab; orgId: string | null }) {
  const validPort = isValidPreviewPort(tab.previewPort) ? tab.previewPort : null;
  const externalTarget = tab.previewUrl?.trim() || null;
  const [portInput, setPortInput] = useState(() => (validPort !== null ? String(validPort) : ''));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<PreviewViewport>({ kind: 'full' });
  const previewTheme = usePreviewTheme();
  const viewportSize = previewViewportSize(viewport);
  const frameClassName = previewViewportFrameClassName(viewport);
  const queryClient = useQueryClient();
  const proxyQuery = usePreviewProxy(orgId, externalTarget ? null : validPort);
  const externalQuery = usePreviewExternalProxy(orgId, externalTarget);
  const query = externalTarget ? externalQuery : proxyQuery;
  const portsQuery = useQuery(previewPortsQuery(orgId));
  const externalOpen = usePreviewExternalOpen({ tab, orgId, initialUrl: externalTarget });
  const session = query.data ?? null;
  const sessionId = session?.id ?? null;
  const sessionUrl = session?.url ?? '';
  const addressOrigin = (() => {
    if (!session) {
      return null;
    }
    if (session.kind === 'external') {
      return previewOriginOf(session.externalUrl) ?? previewOriginOf(session.url);
    }
    if (session.kind === 'proxy' && validPort !== null) {
      return `http://localhost:${validPort}`;
    }
    return previewOriginOf(session.url);
  })();
  const appendConsoleLog = usePreviewConsoleStore((state) => state.appendLog);
  const clearConsoleLogs = usePreviewConsoleStore((state) => state.clearLogs);
  const nextEvalId = usePreviewConsoleStore((state) => state.nextEvalId);
  const registerEvaluator = usePreviewConsoleStore((state) => state.registerEvaluator);
  const unregisterEvaluator = usePreviewConsoleStore((state) => state.unregisterEvaluator);
  const browser = usePreviewBrowser({
    tab,
    sessionId,
    sessionUrl,
    validPort,
    sessionPath: session?.path ?? null,
    addressOrigin,
  });
  const insertTarget = usePreviewInsertTarget(orgId);

  usePreviewBridge(browser.iframeRef, {
    onLocation: (location) => browser.handleLocation(location),
    onConsole: (level, args, timestamp) =>
      appendConsoleLog(tab.id, level, args.join(' '), timestamp),
    onElement: (element) => {
      if (!insertTarget.selectedThreadId) {
        toast.add({ title: 'Select an agent and thread in the preview toolbar', type: 'error' });
        return;
      }
      insertIntoComposer(
        insertTarget.selectedThreadId,
        previewElementInsertPayload(element, browser.currentPageUrl),
      );
      const targetName = previewInsertTargetName(
        insertTarget.selectedAgentName,
        insertTarget.selectedThreadTitle,
      );
      toast.add({
        title: targetName ? `Element added to ${targetName}` : 'Element added to chat',
      });
    },
    onEvalResult: (ok, value) => {
      appendConsoleLog(tab.id, ok ? 'result' : 'error', ok ? value : `Error: ${value}`, Date.now());
    },
    onInspectorStopped: () => browser.resetInspector(),
    onNewTab: (url) => {
      const target = previewAddressTarget(parsePreviewAddress(url, sessionUrl), validPort);
      if (!target) {
        toast.add({ title: PREVIEW_ADDRESS_ERROR, type: 'error' });
        return;
      }
      useIdeStore.getState().openPreview(tab.projectId, target);
    },
  });

  useEffect(() => {
    setPortInput(validPort !== null ? String(validPort) : '');
  }, [validPort]);

  const iframeRef = browser.iframeRef;
  useEffect(() => {
    const evaluator = (code: string) => {
      if (!sessionUrl) {
        return;
      }
      postToPreview(iframeRef.current, sessionUrl, {
        action: 'eval',
        id: nextEvalId(),
        code,
      });
    };
    registerEvaluator(tab.id, evaluator);
    return () => unregisterEvaluator(tab.id, evaluator);
  }, [iframeRef, nextEvalId, registerEvaluator, sessionUrl, tab.id, unregisterEvaluator]);
  useEffect(() => () => clearConsoleLogs(tab.id), [clearConsoleLogs, tab.id]);

  const stopPreview = useMutation({
    mutationFn: (sessionToStop: string) => {
      if (!orgId) {
        throw new Error('Organization context is unavailable for this preview.');
      }
      return deletePreview(orgId, sessionToStop);
    },
    onSuccess: () => {
      if (orgId && validPort !== null) {
        queryClient.removeQueries({
          queryKey: previewProxyQueryKey(orgId, validPort),
          exact: true,
        });
      }
      if (orgId && externalTarget) {
        queryClient.removeQueries({
          queryKey: previewExternalQueryKey(orgId, externalTarget),
          exact: true,
        });
      }
      useIdeStore.getState().setPreviewPort(tab.id, null);
      browser.resetFrame();
    },
    onError: (error) => {
      toast.add({
        title: 'Could not stop preview',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    },
  });

  const renderedFrameSrc = withPreviewTheme(browser.frameUrl, previewTheme);

  const selectPort = (nextPort: number) => {
    if (!isValidPreviewPort(nextPort)) {
      setValidationError(`Enter a port between ${PREVIEW_PORT_MIN} and ${PREVIEW_PORT_MAX}.`);
      return;
    }
    if (!orgId) {
      setValidationError('Organization context is unavailable for this preview.');
      return;
    }
    setValidationError(null);
    if (nextPort === validPort) {
      void queryClient.invalidateQueries({
        queryKey: previewProxyQueryKey(orgId, nextPort),
        exact: true,
      });
      void queryClient.invalidateQueries({
        queryKey: previewPortsQueryKey(orgId),
        exact: true,
      });
      return;
    }
    useIdeStore.getState().setPreviewPort(tab.id, nextPort);
  };
  const submitPort = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    selectPort(Number(portInput));
  };
  const externalQueryError =
    externalTarget && query.error ? externalPreviewErrorMessage(query.error) : null;
  const portForm = (
    <PreviewPortForm
      inputId={`preview-port-${tab.id}`}
      value={portInput}
      error={validationError}
      onChange={(value) => {
        setPortInput(value);
        if (validationError) {
          setValidationError(null);
        }
      }}
      onSubmit={submitPort}
      detectedPorts={portsQuery.data ?? []}
      portsLoading={portsQuery.isFetching}
      portsError={portsQuery.isError}
      onRefreshPorts={() => void portsQuery.refetch()}
      onSelectPort={selectPort}
      externalUrl={externalOpen.url}
      externalError={externalOpen.error ?? externalQueryError}
      externalLoading={externalOpen.loading}
      onExternalUrlChange={externalOpen.changeUrl}
      onOpenExternalUrl={externalOpen.open}
    />
  );
  if (!orgId) {
    return (
      <PreviewPane>
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center p-6 text-center text-muted-foreground text-sm"
          data-testid="preview-missing-org"
          role="status"
        >
          Organization context is unavailable. Reopen this preview from an organization workspace.
        </div>
      </PreviewPane>
    );
  }
  if (!externalTarget && validPort === null) {
    return <PreviewFormPane>{portForm}</PreviewFormPane>;
  }
  const loadingLabel = externalTarget
    ? 'Opening website…'
    : `Starting preview on port ${validPort}…`;
  if (query.isPending) {
    return <PreviewLoading label={loadingLabel} />;
  }
  if (query.isError) {
    if (externalTarget) {
      return <PreviewFormPane>{portForm}</PreviewFormPane>;
    }
    return (
      <PreviewErrorPane text={previewErrorMessage(query.error, validPort)}>
        {portForm}
      </PreviewErrorPane>
    );
  }
  if (!session) {
    return <PreviewLoading label={loadingLabel} />;
  }
  const isExternalSession = session.kind === 'external';
  return (
    <PreviewPane>
      <PreviewBrowserToolbar
        address={browser.addressValue}
        addressError={browser.addressError}
        onAddressChange={browser.setAddress}
        onAddressSubmit={browser.submitAddress}
        canGoBack={browser.history.index > 0}
        canGoForward={browser.history.index < browser.history.paths.length - 1}
        onBack={browser.goBack}
        onForward={browser.goForward}
        viewport={viewport}
        onViewportChange={setViewport}
        inspectorActive={browser.inspectorActive}
        onToggleInspector={browser.toggleInspector}
        onReload={browser.reloadPreview}
        onOpenExternal={() => void openSupportUrl(browser.currentPageUrl)}
        stopPending={stopPreview.isPending}
        onStop={() => {
          if (!stopPreview.isPending) {
            stopPreview.mutate(session.id);
          }
        }}
        detectedPorts={portsQuery.data ?? []}
        insertTarget={<PreviewInsertTargetControl {...insertTarget} />}
      />
      <PreviewViewportCanvas viewport={viewport}>
        <iframe
          key={`${session.id}:${browser.frameKey}`}
          ref={browser.iframeRef}
          className={frameClassName}
          data-testid="preview-frame"
          sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-same-origin"
          src={renderedFrameSrc}
          title={isExternalSession ? 'Website preview' : `Preview on port ${validPort}`}
        />
      </PreviewViewportCanvas>
      <PreviewStatusBar
        session={session}
        validPort={validPort}
        currentPath={browser.currentPath}
        currentPageUrl={browser.currentPageUrl}
        viewportSize={viewportSize}
      />
    </PreviewPane>
  );
}
