import { GlobeIcon } from 'lucide-react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { PREVIEW_PORT_MAX, PREVIEW_PORT_MIN } from '@/features/ide';
import type { PreviewListeningPort } from '@/shared/api/previews';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { PreviewDetectedPorts } from './preview-detected-ports';

export function PreviewPortForm({
  inputId,
  value,
  error,
  onChange,
  onSubmit,
  detectedPorts = [],
  portsLoading = false,
  portsError = false,
  onRefreshPorts,
  onSelectPort,
  externalUrl = '',
  externalError = null,
  externalLoading = false,
  onExternalUrlChange,
  onOpenExternalUrl,
}: {
  inputId: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  detectedPorts?: PreviewListeningPort[];
  portsLoading?: boolean;
  portsError?: boolean;
  onRefreshPorts?: () => void;
  onSelectPort?: (port: number) => void;
  externalUrl?: string;
  externalError?: string | null;
  externalLoading?: boolean;
  onExternalUrlChange?: (value: string) => void;
  onOpenExternalUrl?: (url: string) => void;
}) {
  const inputPort = Number(value);
  const externalInputId = `${inputId}-external`;
  const handleExternalKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    if (!externalLoading) {
      onOpenExternalUrl?.(externalUrl);
    }
  };
  return (
    <form
      className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-border/80 bg-card p-6 shadow-[0_6px_18px_-14px_rgba(24,24,27,0.18),0_1px_3px_rgba(24,24,27,0.04)] dark:shadow-[0_8px_24px_-18px_rgba(0,0,0,0.45),0_1px_4px_rgba(0,0,0,0.18)]"
      data-testid="preview-port-form"
      onSubmit={onSubmit}
    >
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60 text-muted-foreground ring-1 ring-foreground/5">
          <GlobeIcon className="size-5" />
        </span>
        <div className="min-w-0">
          <div className="font-medium text-[15px] leading-5">Open preview</div>
          <p className="text-muted-foreground text-sm">
            Proxy a local dev server or open a reference website.
          </p>
        </div>
      </div>
      <PreviewDetectedPorts
        ports={detectedPorts}
        loading={portsLoading}
        error={portsError}
        activePort={Number.isInteger(inputPort) && inputPort > 0 ? inputPort : null}
        onRefresh={() => onRefreshPorts?.()}
        onSelect={(port) => onSelectPort?.(port)}
      />
      <div className="flex items-end gap-2.5">
        <label
          htmlFor={inputId}
          className="flex min-w-0 flex-1 flex-col gap-1.5 text-muted-foreground text-xs"
        >
          Port
          <Input
            id={inputId}
            type="number"
            min={PREVIEW_PORT_MIN}
            max={PREVIEW_PORT_MAX}
            step={1}
            value={value}
            placeholder="5173"
            className="h-9 font-mono"
            data-testid="preview-port-input"
            aria-invalid={error ? true : undefined}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        </label>
        <Button
          type="submit"
          className="h-9 shrink-0 border border-transparent px-4 dark:border-white/10 dark:bg-white/[0.08] dark:text-foreground dark:active:bg-white/[0.14] dark:hover:bg-white/[0.14]"
          data-testid="preview-open"
        >
          Open preview
        </Button>
      </div>
      {error ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2.5 border-t pt-4">
        <div className="font-medium text-sm">Website</div>
        <div className="flex items-end gap-2.5">
          <label
            htmlFor={externalInputId}
            className="flex min-w-0 flex-1 flex-col gap-1.5 text-muted-foreground text-xs"
          >
            URL
            <Input
              id={externalInputId}
              type="url"
              value={externalUrl}
              placeholder="https://example.com"
              spellCheck={false}
              autoComplete="off"
              className="h-9"
              data-testid="preview-external-url"
              aria-invalid={externalError ? true : undefined}
              onChange={(event) => onExternalUrlChange?.(event.currentTarget.value)}
              onKeyDown={handleExternalKeyDown}
            />
          </label>
          <Button
            type="button"
            disabled={externalLoading}
            className="h-9 shrink-0 border border-transparent px-4 dark:border-white/10 dark:bg-white/[0.08] dark:text-foreground dark:active:bg-white/[0.14] dark:hover:bg-white/[0.14]"
            data-testid="preview-external-open"
            onClick={() => onOpenExternalUrl?.(externalUrl)}
          >
            {externalLoading ? (
              <>
                <Spinner className="size-3.5" />
                Opening…
              </>
            ) : (
              'Open website'
            )}
          </Button>
        </div>
        {externalError ? (
          <p className="text-destructive text-xs" role="alert">
            {externalError}
          </p>
        ) : null}
      </div>
      <div className="flex items-center justify-center border-t pt-4 text-muted-foreground text-xs">
        Harnesys Preview · local dev server or website
      </div>
    </form>
  );
}
