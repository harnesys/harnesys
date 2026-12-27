import { useId } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Slider } from '@/shared/ui/slider';
import { Spinner } from '@/shared/ui/spinner';
import { Textarea } from '@/shared/ui/textarea';
import type { VariantPatchDraft } from '../model/lab-patch';

function FieldLabel({ children }: { children: string }) {
  return <span className="font-medium text-muted-foreground text-xs">{children}</span>;
}

export function GenerationNumberField({
  field,
  label,
  value,
  placeholder,
  step,
  min,
  max,
  disabled,
  onChange,
}: {
  field: keyof VariantPatchDraft;
  label: string;
  value: string;
  placeholder?: string;
  step?: string;
  min?: number;
  max?: number;
  disabled?: boolean;
  onChange: (field: keyof VariantPatchDraft, value: string) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1.5 text-sm">
      <FieldLabel>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        step={step}
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(field, event.target.value)}
        placeholder={placeholder ?? 'Provider default'}
        disabled={disabled}
        className="w-full"
      />
    </label>
  );
}

function parseOptional(value: string): number | undefined {
  if (value.trim().length === 0) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function GenerationSliderField({
  field,
  label,
  value,
  min,
  max,
  step = 0.01,
  fallback,
  disabled,
  onChange,
}: {
  field: keyof VariantPatchDraft;
  label: string;
  value: string;
  min: number;
  max: number;
  step?: number;
  fallback: number;
  disabled?: boolean;
  onChange: (field: keyof VariantPatchDraft, value: string) => void;
}) {
  const id = useId();
  const parsed = parseOptional(value);
  const display = parsed ?? fallback;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id}>
          <FieldLabel>{label}</FieldLabel>
        </label>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {parsed === undefined ? 'Default' : parsed.toFixed(2)}
        </span>
      </div>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={display}
        disabled={disabled}
        onValueChange={(next) => {
          const resolved = Array.isArray(next) ? next[0] : next;
          if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
            return;
          }
          onChange(field, clamp(resolved, min, max).toFixed(2));
        }}
      />
    </div>
  );
}

export function ModelCatalogNotice({
  pending,
  errorMessage,
  empty,
  onRetry,
}: {
  pending: boolean;
  errorMessage: string | null;
  empty: boolean;
  onRetry: () => void;
}) {
  if (pending) {
    return (
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        Loading organization models…
      </span>
    );
  }
  if (errorMessage) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-destructive text-xs">
        Could not load models: {errorMessage}
        <Button variant="outline" size="xs" onClick={onRetry}>
          Retry
        </Button>
      </span>
    );
  }
  if (empty) {
    return (
      <span className="text-muted-foreground text-xs">
        No chat models are attached in this organization. The base model stays inherited unless one
        is attached in Settings → Integrations → Providers.
      </span>
    );
  }
  return null;
}

export function ModelLabel({ children }: { children: string }) {
  return <FieldLabel>{children}</FieldLabel>;
}

export function JsonGenerationField({
  label,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1.5 text-sm [grid-column:1/-1]">
      <FieldLabel>{label}</FieldLabel>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="max-h-40 min-h-16 font-mono text-xs"
        placeholder={placeholder}
        disabled={disabled}
      />
    </label>
  );
}

export function EvalLabGenerationFields({
  draft,
  disabled,
  onChange,
}: {
  draft: VariantPatchDraft;
  disabled?: boolean;
  onChange: (field: keyof VariantPatchDraft, value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <FieldLabel>Generation</FieldLabel>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        <GenerationSliderField
          field="temperature"
          label="Temperature"
          value={draft.temperature}
          min={0}
          max={2}
          fallback={1}
          disabled={disabled}
          onChange={onChange}
        />
        <GenerationSliderField
          field="topP"
          label="Top P"
          value={draft.topP}
          min={0}
          max={1}
          fallback={1}
          disabled={disabled}
          onChange={onChange}
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3">
        <GenerationNumberField
          field="maxTokens"
          label="Max tokens"
          value={draft.maxTokens}
          step="1"
          min={1}
          disabled={disabled}
          onChange={onChange}
        />
        <GenerationNumberField
          field="seed"
          label="Seed"
          value={draft.seed}
          step="1"
          disabled={disabled}
          onChange={onChange}
        />
      </div>
      <details className="group border-border/50 border-t pt-3">
        <summary className="cursor-pointer font-medium text-muted-foreground text-xs">
          Advanced generation
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
            <GenerationSliderField
              field="frequencyPenalty"
              label="Frequency penalty"
              value={draft.frequencyPenalty}
              min={-2}
              max={2}
              fallback={0}
              disabled={disabled}
              onChange={onChange}
            />
            <GenerationSliderField
              field="presencePenalty"
              label="Presence penalty"
              value={draft.presencePenalty}
              min={-2}
              max={2}
              fallback={0}
              disabled={disabled}
              onChange={onChange}
            />
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
            <GenerationNumberField
              field="contextWindowTokens"
              label="Context window tokens"
              value={draft.contextWindowTokens}
              step="1"
              min={1}
              disabled={disabled}
              onChange={onChange}
            />
            <GenerationNumberField
              field="streamIdleTimeoutMs"
              label="Stream idle timeout (ms)"
              value={draft.streamIdleTimeoutMs}
              step="1"
              min={1}
              disabled={disabled}
              onChange={onChange}
            />
            <GenerationNumberField
              field="providerRetryAttempts"
              label="Provider retry attempts"
              value={draft.providerRetryAttempts}
              step="1"
              min={1}
              disabled={disabled}
              onChange={onChange}
            />
            <JsonGenerationField
              label="Model limits (JSON, optional)"
              value={draft.modelLimitsJson}
              placeholder='{"rpm": 60, "tpm": 200000}'
              disabled={disabled}
              onChange={(value) => onChange('modelLimitsJson', value)}
            />
            <JsonGenerationField
              label="Context settings (JSON, optional)"
              value={draft.contextJson}
              placeholder='{"usageAnchor": true, "spawnResultHeadChars": 12000}'
              disabled={disabled}
              onChange={(value) => onChange('contextJson', value)}
            />
          </div>
        </div>
      </details>
      <span className="text-[11px] text-muted-foreground">
        Blank fields use provider defaults. Only changed values are saved.
        {draft.modelProvider.length === 0 ? ' Select a model before overriding generation.' : ''}
      </span>
    </div>
  );
}
