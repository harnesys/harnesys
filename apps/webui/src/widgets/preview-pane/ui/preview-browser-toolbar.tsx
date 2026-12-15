import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ExternalLinkIcon,
  type LucideIcon,
  MousePointerClickIcon,
  PowerIcon,
  RotateCwIcon,
  SquareTerminalIcon,
} from 'lucide-react';
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useId,
} from 'react';
import type { PreviewListeningPort } from '@/shared/api/previews';
import {
  FileViewerToolbar,
  VIEWER_TOOLBAR_BUTTON,
  ViewerToolbarButton,
} from '@/shared/ui/file-viewer-toolbar';
import { Input } from '@/shared/ui/input';
import { type PreviewViewport, PreviewViewportControl } from '@/shared/ui/preview-viewport';
import { INSPECTOR_LABEL } from '../model/preview-bridge';

function HistoryButton({
  icon: Icon,
  label,
  testId,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  testId: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={VIEWER_TOOLBAR_BUTTON}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  );
}

export interface PreviewBrowserToolbarProps {
  address: string;
  addressError: string | null;
  onAddressChange: (value: string) => void;
  onAddressSubmit: (value: string, newTab: boolean) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  viewport: PreviewViewport;
  onViewportChange: (viewport: PreviewViewport) => void;
  inspectorActive: boolean;
  onToggleInspector: () => void;
  consoleOpen: boolean;
  onToggleConsole: () => void;
  onReload: () => void;
  onOpenExternal: () => void;
  stopPending: boolean;
  onStop: () => void;
  detectedPorts?: PreviewListeningPort[];
  insertTarget?: ReactNode;
}

export function PreviewBrowserToolbar({
  address,
  addressError,
  onAddressChange,
  onAddressSubmit,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  viewport,
  onViewportChange,
  inspectorActive,
  onToggleInspector,
  consoleOpen,
  onToggleConsole,
  onReload,
  onOpenExternal,
  stopPending,
  onStop,
  detectedPorts = [],
  insertTarget,
}: PreviewBrowserToolbarProps) {
  const suggestionsId = useId();
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onAddressSubmit(address, false);
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) {
      return;
    }
    event.preventDefault();
    onAddressSubmit(address, true);
  };
  return (
    <FileViewerToolbar className="min-w-0 max-w-[calc(100%-1.5rem)]">
      <HistoryButton
        icon={ArrowLeftIcon}
        label="Back"
        testId="preview-back"
        disabled={!canGoBack}
        onClick={onBack}
      />
      <HistoryButton
        icon={ArrowRightIcon}
        label="Forward"
        testId="preview-forward"
        disabled={!canGoForward}
        onClick={onForward}
      />
      <form
        className="relative w-48 min-w-0 px-0.5 sm:w-64"
        data-testid="preview-address-form"
        onSubmit={handleSubmit}
      >
        <Input
          type="text"
          value={address}
          placeholder="/ or localhost:5174/path"
          aria-label="Preview address"
          aria-invalid={addressError ? true : undefined}
          title={addressError ?? undefined}
          spellCheck={false}
          autoComplete="off"
          data-testid="preview-address"
          list={detectedPorts.length > 0 ? suggestionsId : undefined}
          className="h-6 min-w-0 font-mono text-muted-foreground text-xs placeholder:text-muted-foreground focus:text-foreground focus-visible:text-foreground"
          onChange={(event) => onAddressChange(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
        />
        {detectedPorts.length > 0 ? (
          <datalist id={suggestionsId}>
            {detectedPorts.map((entry) => (
              <option key={entry.port} value={`localhost:${entry.port}`} />
            ))}
          </datalist>
        ) : null}
        {addressError ? (
          <span
            className="absolute top-full right-0 left-0 mt-1 truncate rounded-md bg-background/95 px-2 py-0.5 text-center text-[11px] text-destructive shadow-sm backdrop-blur-sm"
            role="alert"
            data-testid="preview-address-error"
          >
            {addressError}
          </span>
        ) : null}
      </form>
      {insertTarget}
      <ViewerToolbarButton
        icon={MousePointerClickIcon}
        label={INSPECTOR_LABEL}
        testId="preview-inspector"
        pressed={inspectorActive}
        onClick={onToggleInspector}
      />
      <ViewerToolbarButton
        icon={SquareTerminalIcon}
        label="Toggle console"
        testId="preview-console-toggle"
        pressed={consoleOpen}
        onClick={onToggleConsole}
      />
      <PreviewViewportControl viewport={viewport} onChange={onViewportChange} />
      <ViewerToolbarButton
        icon={RotateCwIcon}
        label="Reload preview"
        testId="preview-reload"
        onClick={onReload}
      />
      <ViewerToolbarButton
        icon={ExternalLinkIcon}
        label="Open in browser"
        testId="preview-open-external"
        onClick={onOpenExternal}
      />
      <ViewerToolbarButton
        icon={PowerIcon}
        label={stopPending ? 'Stopping preview' : 'Stop preview'}
        testId="preview-stop"
        onClick={onStop}
      />
    </FileViewerToolbar>
  );
}
