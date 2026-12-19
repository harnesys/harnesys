import { useState } from 'react';
import { Slider } from '@/shared/ui/slider';
import { effortLabel } from './effort-label';

export function EffortSlider({
  id,
  levels,
  value,
  fallback,
  disabled = false,
  emptyLabel,
  onReset,
  onChange,
}: {
  id: string;
  levels: string[];
  value: string | null;
  fallback?: string;
  disabled?: boolean;
  emptyLabel?: string;
  onReset?: () => void;
  onChange: (next: string | null) => void;
}) {
  const initial = value ?? (fallback && levels.includes(fallback) ? fallback : undefined);
  const initialIndex = initial ? levels.indexOf(initial) : 0;
  const [draft, setDraft] = useState<number | null>(null);
  const index = draft ?? Math.max(0, initialIndex);
  const current = levels[index] ?? initial;
  const max = Math.max(0, levels.length - 1);
  const display = value ? effortLabel(current ?? '') : (emptyLabel ?? effortLabel(current ?? ''));
  return (
    <div className="flex flex-col gap-1.5" data-slot="effort-slider" data-testid={id}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">Effort</span>
        <span className="flex items-center gap-2">
          {value && onReset ? (
            <button
              type="button"
              className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
              disabled={disabled}
              onClick={onReset}
            >
              Use default
            </button>
          ) : null}
          <span className="font-medium text-[12px]">{display}</span>
        </span>
      </div>
      <Slider
        min={0}
        max={max}
        step={1}
        value={index}
        disabled={disabled}
        onValueChange={(next) => {
          const resolved = Array.isArray(next) ? next[0] : next;
          if (typeof resolved === 'number' && Number.isFinite(resolved)) {
            setDraft(resolved);
          }
        }}
        onValueCommitted={() => {
          if (draft === null) {
            return;
          }
          const next = levels[draft];
          setDraft(null);
          if (next && next !== value) {
            onChange(next);
          }
        }}
      />
      <div className="mt-1.5 flex justify-between font-mono text-[9px] text-muted-foreground/70">
        <span>{effortLabel(levels[0] ?? '')}</span>
        <span>{effortLabel(levels[max] ?? '')}</span>
      </div>
    </div>
  );
}
