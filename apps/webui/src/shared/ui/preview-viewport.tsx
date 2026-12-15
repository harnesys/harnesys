import { CheckIcon, MonitorSmartphoneIcon } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { VIEWER_TOOLBAR_BUTTON } from '@/shared/ui/file-viewer-toolbar';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

export type PreviewViewportPresetId = 'mobile' | 'tablet' | 'laptop' | 'desktop';

export interface PreviewViewportPreset {
  id: PreviewViewportPresetId;
  label: string;
  width: number;
  height: number;
}

export type PreviewViewport =
  | { kind: 'full' }
  | { kind: 'preset'; preset: PreviewViewportPresetId }
  | { kind: 'custom'; width: number; height: number };

export interface PreviewViewportSize {
  width: number;
  height: number;
}

export const PREVIEW_VIEWPORT_MIN = 200;
export const PREVIEW_VIEWPORT_MAX = 4000;

export const PREVIEW_VIEWPORT_PRESETS: readonly PreviewViewportPreset[] = [
  { id: 'mobile', label: 'Mobile', width: 390, height: 844 },
  { id: 'tablet', label: 'Tablet', width: 768, height: 1024 },
  { id: 'laptop', label: 'Laptop', width: 1280, height: 800 },
  { id: 'desktop', label: 'Desktop', width: 1440, height: 900 },
];

const DEFAULT_CUSTOM: PreviewViewportSize = { width: 1280, height: 800 };

export function previewViewportSize(viewport: PreviewViewport): PreviewViewportSize | null {
  if (viewport.kind === 'full') {
    return null;
  }
  if (viewport.kind === 'custom') {
    return { width: viewport.width, height: viewport.height };
  }
  const preset = PREVIEW_VIEWPORT_PRESETS.find((item) => item.id === viewport.preset);
  return preset ? { width: preset.width, height: preset.height } : null;
}

export function PreviewViewportCanvas({
  viewport,
  children,
}: {
  viewport: PreviewViewport;
  children: ReactNode;
}) {
  const size = previewViewportSize(viewport);
  if (!size) {
    return (
      <div
        className="flex min-h-0 flex-1 flex-col"
        data-testid="preview-viewport-canvas"
        data-viewport-mode="full"
      >
        <div className="flex min-h-0 flex-1 flex-col" data-testid="preview-viewport-frame">
          {children}
        </div>
      </div>
    );
  }
  return (
    <div
      className="flex min-h-0 flex-1 overflow-auto bg-muted/20 p-4"
      data-testid="preview-viewport-canvas"
      data-viewport-mode="fixed"
    >
      <div
        className="m-auto shrink-0 overflow-hidden rounded-lg border bg-white shadow-sm"
        data-testid="preview-viewport-frame"
        style={{ width: size.width, height: size.height }}
      >
        {children}
      </div>
    </div>
  );
}

export function previewViewportFrameClassName(viewport: PreviewViewport): string {
  return viewport.kind === 'full'
    ? 'min-h-0 w-full flex-1 border-0 bg-white'
    : 'block h-full w-full border-0 bg-white';
}

function validateDimension(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number(value);
  if (parsed < PREVIEW_VIEWPORT_MIN || parsed > PREVIEW_VIEWPORT_MAX) {
    return null;
  }
  return parsed;
}

function customDraftFromViewport(viewport: PreviewViewport): PreviewViewportSize {
  if (viewport.kind === 'custom') {
    return { width: viewport.width, height: viewport.height };
  }
  return DEFAULT_CUSTOM;
}

function ViewportOption({
  label,
  dimensions,
  active,
  testId,
  onSelect,
}: {
  label: string;
  dimensions: string;
  active: boolean;
  testId: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid={testId}
      onClick={onSelect}
      className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm outline-hidden hover:bg-accent focus-visible:bg-accent"
    >
      <span>{label}</span>
      <span className="ml-auto font-mono text-muted-foreground text-xs">{dimensions}</span>
      <span className="flex size-4 shrink-0 items-center justify-center">
        {active ? <CheckIcon className="size-3.5" aria-hidden="true" /> : null}
      </span>
    </button>
  );
}

export function PreviewViewportControl({
  viewport,
  onChange,
}: {
  viewport: PreviewViewport;
  onChange: (viewport: PreviewViewport) => void;
}) {
  const [open, setOpen] = useState(false);
  const [widthInput, setWidthInput] = useState(() =>
    String(customDraftFromViewport(viewport).width),
  );
  const [heightInput, setHeightInput] = useState(() =>
    String(customDraftFromViewport(viewport).height),
  );
  const [error, setError] = useState<string | null>(null);
  const select = (next: PreviewViewport) => {
    onChange(next);
    setOpen(false);
  };
  const submitCustom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const width = validateDimension(widthInput);
    const height = validateDimension(heightInput);
    if (width === null || height === null) {
      setError(
        `Width and height must be whole numbers between ${PREVIEW_VIEWPORT_MIN} and ${PREVIEW_VIEWPORT_MAX}.`,
      );
      return;
    }
    setError(null);
    select({ kind: 'custom', width, height });
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            title="Preview size"
            aria-label="Preview size"
            data-testid="preview-size"
            className={cn(
              VIEWER_TOOLBAR_BUTTON,
              viewport.kind !== 'full' && 'bg-accent text-foreground',
            )}
          />
        }
      >
        <MonitorSmartphoneIcon className="size-3.5" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="w-64 p-1">
        <div className="flex flex-col">
          <ViewportOption
            label="Full width"
            dimensions="Fluid"
            active={viewport.kind === 'full'}
            testId="preview-size-full"
            onSelect={() => select({ kind: 'full' })}
          />
          {PREVIEW_VIEWPORT_PRESETS.map((preset) => (
            <ViewportOption
              key={preset.id}
              label={preset.label}
              dimensions={`${preset.width}×${preset.height}`}
              active={viewport.kind === 'preset' && viewport.preset === preset.id}
              testId={`preview-size-${preset.id}`}
              onSelect={() => select({ kind: 'preset', preset: preset.id })}
            />
          ))}
          <div className="my-1 h-px bg-border" />
          <form className="flex flex-col gap-1.5 px-1.5 pb-1" onSubmit={submitCustom}>
            <div className="flex items-center justify-between">
              <span className="font-medium text-muted-foreground text-xs">Custom</span>
              {viewport.kind === 'custom' ? (
                <CheckIcon className="size-3.5" aria-hidden="true" />
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                min={PREVIEW_VIEWPORT_MIN}
                max={PREVIEW_VIEWPORT_MAX}
                step={1}
                inputMode="numeric"
                aria-label="Custom width"
                aria-invalid={error ? true : undefined}
                data-testid="preview-size-width"
                placeholder="Width"
                value={widthInput}
                onChange={(event) => {
                  setWidthInput(event.target.value);
                  if (error) {
                    setError(null);
                  }
                }}
              />
              <span className="text-muted-foreground text-xs" aria-hidden="true">
                ×
              </span>
              <Input
                type="number"
                min={PREVIEW_VIEWPORT_MIN}
                max={PREVIEW_VIEWPORT_MAX}
                step={1}
                inputMode="numeric"
                aria-label="Custom height"
                aria-invalid={error ? true : undefined}
                data-testid="preview-size-height"
                placeholder="Height"
                value={heightInput}
                onChange={(event) => {
                  setHeightInput(event.target.value);
                  if (error) {
                    setError(null);
                  }
                }}
              />
              <Button type="submit" variant="outline" size="xs" data-testid="preview-size-apply">
                Apply
              </Button>
            </div>
            {error ? (
              <p className="text-destructive text-xs" role="alert" data-testid="preview-size-error">
                {error}
              </p>
            ) : null}
          </form>
        </div>
      </PopoverContent>
    </Popover>
  );
}
