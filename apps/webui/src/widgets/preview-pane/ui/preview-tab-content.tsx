import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLinkIcon, PowerIcon, RotateCwIcon } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import {
  type IdeTab,
  isValidPreviewPort,
  PREVIEW_PORT_MAX,
  PREVIEW_PORT_MIN,
  useIdeStore,
} from '@/features/ide';
import { openSupportUrl } from '@/features/support/model/support-links';
import { deletePreview, type PreviewSessionView } from '@/shared/api/previews';
import { cn } from '@/shared/lib/utils';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import {
  FileViewerToolbar,
  ViewerToolbarButton,
  type ViewerWidthMode,
  ViewerWidthToggle,
} from '@/shared/ui/file-viewer-toolbar';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';
import { previewProxyQueryKey, usePreviewProxy } from '../model/preview-proxy';
import { PreviewPortForm } from './preview-port-form';

function previewErrorMessage(error: Error, port: number): string {
  const reason = error.message.trim();
  const hint = `Check that your dev server is running on port ${port}, then try again.`;
  return reason ? `${reason} ${hint}` : hint;
}

export function PreviewTabContent({ tab, orgId }: { tab: IdeTab; orgId: string | null }) {
  const validPort = isValidPreviewPort(tab.previewPort) ? tab.previewPort : null;
  const [portInput, setPortInput] = useState(() => (validPort !== null ? String(validPort) : ''));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [widthMode, setWidthMode] = useState<ViewerWidthMode>('container');
  const [frameKey, setFrameKey] = useState(0);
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
      <div className="relative flex min-h-0 flex-1 flex-col bg-muted/20" data-testid="preview-pane">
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
      <div className="relative flex min-h-0 flex-1 flex-col bg-muted/20" data-testid="preview-pane">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6">
          {portForm}
        </div>
      </div>
    );
  }
  if (query.isPending) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col bg-muted/20" data-testid="preview-pane">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
          <Spinner className="size-5" />
          <span className="text-sm">Starting preview on port {validPort}…</span>
        </div>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col bg-muted/20" data-testid="preview-pane">
        <PreviewHint text={previewErrorMessage(query.error, validPort)} />
        <div className="flex shrink-0 justify-center px-4 pb-6">{portForm}</div>
      </div>
    );
  }
  const session = query.data;
  if (!session) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col bg-muted/20" data-testid="preview-pane">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
          <Spinner className="size-5" />
          <span className="text-sm">Starting preview on port {validPort}…</span>
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-muted/20" data-testid="preview-pane">
      <FileViewerToolbar>
        <ViewerWidthToggle
          mode={widthMode}
          onToggle={() => setWidthMode((mode) => (mode === 'full' ? 'container' : 'full'))}
        />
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
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-sm',
            widthMode === 'container' && 'mx-auto w-full max-w-6xl',
          )}
        >
          <iframe
            key={`${session.id}:${frameKey}`}
            className="min-h-0 w-full flex-1 border-0 bg-white"
            data-testid="preview-frame"
            sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-same-origin"
            src={session.url}
            title={`Preview on port ${validPort}`}
          />
        </div>
      </div>
      <FileViewerStatusBar path={session.url}>
        <span className="px-1">Port {validPort}</span>
        <span className="px-1">Dev server</span>
      </FileViewerStatusBar>
    </div>
  );
}
