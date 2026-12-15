import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLinkIcon, PowerIcon, RotateCwIcon } from 'lucide-react';
import { type CSSProperties, type FormEvent, useEffect, useState } from 'react';
import {
  type IdeTab,
  isValidPreviewPort,
  PREVIEW_PORT_MAX,
  PREVIEW_PORT_MIN,
  useIdeStore,
} from '@/features/ide';
import { openSupportUrl } from '@/features/support/model/support-links';
import { deletePreview, type PreviewSessionView } from '@/shared/api/previews';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import { FileViewerToolbar, ViewerToolbarButton } from '@/shared/ui/file-viewer-toolbar';
import { usePreviewTheme, withPreviewTheme } from '@/shared/ui/preview-theme';
import {
  type PreviewViewport,
  PreviewViewportCanvas,
  PreviewViewportControl,
  previewViewportFrameClassName,
  previewViewportSize,
} from '@/shared/ui/preview-viewport';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';
import { previewProxyQueryKey, usePreviewProxy } from '../model/preview-proxy';
import { PreviewPortForm } from './preview-port-form';

const previewCanvasStyle = {
  background:
    'radial-gradient(ellipse 70% 55% at 50% 40%, color-mix(in oklab, var(--live) 6%, transparent), transparent 70%)',
} satisfies CSSProperties;

function previewErrorMessage(error: Error, port: number): string {
  const reason = error.message.trim();
  const hint = `Check that your dev server is running on port ${port}, then try again.`;
  return reason ? `${reason} ${hint}` : hint;
}

export function PreviewTabContent({ tab, orgId }: { tab: IdeTab; orgId: string | null }) {
  const validPort = isValidPreviewPort(tab.previewPort) ? tab.previewPort : null;
  const [portInput, setPortInput] = useState(() => (validPort !== null ? String(validPort) : ''));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [viewport, setViewport] = useState<PreviewViewport>({ kind: 'full' });
  const previewTheme = usePreviewTheme();
  const viewportSize = previewViewportSize(viewport);
  const frameClassName = previewViewportFrameClassName(viewport);
  const queryClient = useQueryClient();
  const query = usePreviewProxy(orgId, validPort);
  useEffect(() => {
    setPortInput(validPort !== null ? String(validPort) : '');
  }, [validPort]);
  const stopPreview = useMutation({
    mutationFn: (sessionId: string) => {
      if (!orgId) {
        throw new Error('Organization context is unavailable for this preview.');
      }
      return deletePreview(orgId, sessionId);
    },
    onSuccess: () => {
      if (orgId && validPort !== null) {
        queryClient.removeQueries({
          queryKey: previewProxyQueryKey(orgId, validPort),
          exact: true,
        });
      }
      useIdeStore.getState().setPreviewPort(tab.id, null);
      setFrameKey(0);
    },
    onError: (error) => {
      toast.add({
        title: 'Could not stop preview',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    },
  });
  const sessionId = query.data?.id ?? null;
  useEffect(() => {
    if (!orgId || validPort === null || !sessionId) {
      return;
    }
    const queryKey = previewProxyQueryKey(orgId, validPort);
    return () => {
      void deletePreview(orgId, sessionId).catch(() => undefined);
      const cached = queryClient.getQueryData<PreviewSessionView>(queryKey);
      if (!cached || cached.id === sessionId) {
        queryClient.removeQueries({ queryKey, exact: true });
      }
    };
  }, [orgId, validPort, sessionId, queryClient]);
  const submitPort = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextPort = Number(portInput);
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
      return;
    }
    useIdeStore.getState().setPreviewPort(tab.id, nextPort);
  };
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
    />
  );
  if (!orgId) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center p-6 text-center text-muted-foreground text-sm"
          data-testid="preview-missing-org"
          role="status"
        >
          Organization context is unavailable. Reopen this preview from an organization workspace.
        </div>
      </div>
    );
  }
  if (validPort === null) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center p-6"
          style={previewCanvasStyle}
        >
          {portForm}
        </div>
      </div>
    );
  }
  if (query.isPending) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-muted-foreground"
          style={previewCanvasStyle}
        >
          <Spinner className="size-5" />
          <span className="text-sm">Starting preview on port {validPort}…</span>
        </div>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div
        className="relative flex min-h-0 flex-1 flex-col"
        data-testid="preview-pane"
        style={previewCanvasStyle}
      >
        <PreviewHint text={previewErrorMessage(query.error, validPort)} />
        <div className="flex shrink-0 justify-center px-4 pb-6">{portForm}</div>
      </div>
    );
  }
  const session = query.data;
  if (!session) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-muted-foreground"
          style={previewCanvasStyle}
        >
          <Spinner className="size-5" />
          <span className="text-sm">Starting preview on port {validPort}…</span>
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
      <FileViewerToolbar>
        <PreviewViewportControl viewport={viewport} onChange={setViewport} />
        <ViewerToolbarButton
          icon={RotateCwIcon}
          label="Reload preview"
          testId="preview-reload"
          onClick={() => setFrameKey((key) => key + 1)}
        />
        <ViewerToolbarButton
          icon={ExternalLinkIcon}
          label="Open in browser"
          testId="preview-open-external"
          onClick={() => void openSupportUrl(session.url)}
        />
        <ViewerToolbarButton
          icon={PowerIcon}
          label={stopPreview.isPending ? 'Stopping preview' : 'Stop preview'}
          testId="preview-stop"
          onClick={() => {
            if (!stopPreview.isPending) {
              stopPreview.mutate(session.id);
            }
          }}
        />
      </FileViewerToolbar>
      <PreviewViewportCanvas viewport={viewport}>
        <iframe
          key={`${session.id}:${frameKey}`}
          className={frameClassName}
          data-testid="preview-frame"
          sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-same-origin"
          src={withPreviewTheme(session.url, previewTheme)}
          title={`Preview on port ${validPort}`}
        />
      </PreviewViewportCanvas>
      <FileViewerStatusBar path={session.url}>
        <span className="px-1">Port {validPort}</span>
        {viewportSize ? (
          <span className="px-1" data-testid="preview-viewport-dimensions">
            {viewportSize.width}×{viewportSize.height}
          </span>
        ) : null}
        <span className="px-1">Dev server</span>
      </FileViewerStatusBar>
    </div>
  );
}
