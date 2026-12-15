import { GlobeIcon } from 'lucide-react';
import type { FormEvent } from 'react';
import { PREVIEW_PORT_MAX, PREVIEW_PORT_MIN } from '@/features/ide';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export function PreviewPortForm({
  inputId,
  value,
  error,
  onChange,
  onSubmit,
}: {
  inputId: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form
      className="flex w-full max-w-sm flex-col gap-3 rounded-lg border bg-background p-4 shadow-sm"
      data-testid="preview-port-form"
      onSubmit={onSubmit}
    >
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <GlobeIcon className="size-4" />
        </span>
        <div className="min-w-0">
          <div className="font-medium text-sm">Open local preview</div>
          <p className="text-muted-foreground text-xs">
            Proxy a dev server running on a local port.
          </p>
        </div>
      </div>
      <div className="flex items-end gap-2">
        <label
          htmlFor={inputId}
          className="flex min-w-0 flex-1 flex-col gap-1 text-muted-foreground text-xs"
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
            data-testid="preview-port-input"
            aria-invalid={error ? true : undefined}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        </label>
        <Button type="submit" size="sm" data-testid="preview-open">
          Open preview
        </Button>
      </div>
      {error ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
