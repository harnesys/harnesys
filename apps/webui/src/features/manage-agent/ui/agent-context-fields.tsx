import {
  DEFAULT_TOOL_OUTPUT_HEAD_CHARS,
  DEFAULT_TOOL_OUTPUT_MAX_CHARS,
  DEFAULT_TOOL_OUTPUT_TAIL_CHARS,
} from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { type Control, Controller } from 'react-hook-form';
import { providersQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { type AgentFieldsInput, type AgentFieldsOutput } from '../model/agent-fields';
import { modelIdOfRef, refOfModelId } from '../model/agent-graph-model-ref';
import { ModelSelect } from './model-select';

type AgentFieldsControl = Control<AgentFieldsInput, unknown, AgentFieldsOutput>;
const HINT_CLASS = 'text-[11px] text-muted-foreground leading-snug';
type ContextNumberField =
  | 'ctxLengthCutContinuations'
  | 'providerRetryAttempts'
  | 'modelLimitRpm'
  | 'modelLimitRpd'
  | 'modelLimitTpm'
  | 'modelLimitTpd'
  | 'ctxSpawnHeadChars'
  | 'ctxSpawnTailChars'
  | 'toolOutputMaxChars'
  | 'toolOutputHeadChars'
  | 'toolOutputTailChars';
function ContextNumber({
  control,
  name,
  label,
  description,
  placeholder,
  idPrefix,
  onCommit,
}: {
  control: AgentFieldsControl;
  name: ContextNumberField;
  label: string;
  description: string;
  placeholder: string;
  idPrefix: string;
  onCommit?: () => void;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field className="gap-1.5" data-invalid={fieldState.invalid || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-${name}`}>{label}</FieldLabel>
          <Input
            id={`${idPrefix}-${name}`}
            inputMode="numeric"
            placeholder={placeholder}
            aria-invalid={fieldState.invalid || undefined}
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={field.onChange}
            onBlur={() => {
              field.onBlur();
              onCommit?.();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
            name={field.name}
            ref={field.ref}
          />
          <FieldDescription className={HINT_CLASS}>{description}</FieldDescription>
          {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
        </Field>
      )}
    />
  );
}
function UsageAnchorToggle({
  control,
  idPrefix,
  onCommit,
}: {
  control: AgentFieldsControl;
  idPrefix: string;
  onCommit?: () => void;
}) {
  return (
    <Controller
      control={control}
      name="ctxUsageAnchor"
      render={({ field }) => (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-ctxUsageAnchor`}>
            Anchor estimates on measured usage
          </FieldLabel>
          <ToggleGroup
            variant="segment"
            value={[field.value ? 'on' : 'off']}
            onValueChange={(value) => {
              field.onChange(value[0] === 'on');
              onCommit?.();
            }}
          >
            <ToggleGroupItem value="off">Off</ToggleGroupItem>
            <ToggleGroupItem value="on">On</ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription className={HINT_CLASS}>
            Estimate context from the provider's measured token usage instead of text alone. Turn
            off when usage reporting is unreliable.
          </FieldDescription>
        </Field>
      )}
    />
  );
}
function RedactSecretsToggle({
  control,
  idPrefix,
  onCommit,
}: {
  control: AgentFieldsControl;
  idPrefix: string;
  onCommit?: () => void;
}) {
  return (
    <Controller
      control={control}
      name="toolOutputRedactSecrets"
      render={({ field }) => (
        <Field className="gap-1.5">
          <FieldLabel htmlFor={`${idPrefix}-toolOutputRedactSecrets`}>
            Redact secrets in spilled output
          </FieldLabel>
          <ToggleGroup
            variant="segment"
            value={[field.value ? 'on' : 'off']}
            onValueChange={(value) => {
              field.onChange(value[0] === 'on');
              onCommit?.();
            }}
          >
            <ToggleGroupItem value="off">Off</ToggleGroupItem>
            <ToggleGroupItem value="on">On</ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription className={HINT_CLASS}>
            Masks known secret values before the result is cut and written to the file.
          </FieldDescription>
        </Field>
      )}
    />
  );
}
export function AgentContextFields({
  control,
  idPrefix = 'agent',
  orgId,
  onCommit,
}: {
  control: AgentFieldsControl;
  idPrefix?: string;
  orgId?: string;
  onCommit?: () => void;
}) {
  return (
    <>
      {orgId ? <FallbackModelsField control={control} idPrefix={idPrefix} orgId={orgId} /> : null}
      <FieldSet className="gap-2.5">
        <FieldLegend variant="label" className="text-muted-foreground text-xs">
          Spawn results
        </FieldLegend>
        <div className="grid grid-cols-2 gap-2.5">
          <ContextNumber
            control={control}
            name="ctxSpawnHeadChars"
            label="Keep head, chars (0 = unlimited)"
            description="Characters of each subagent result kept from the start. 0 = unlimited. Default 12000. The full result is saved to a thread file."
            placeholder="12000"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="ctxSpawnTailChars"
            label="Keep tail, chars"
            description="Characters of each subagent result kept from the end. Default 4000. The full result is saved to a thread file."
            placeholder="4000"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
        </div>
      </FieldSet>
      <FieldSet className="gap-2.5" data-testid={`${idPrefix}-tool-output-fields`}>
        <FieldLegend variant="label" className="text-muted-foreground text-xs">
          Tool output
        </FieldLegend>
        <FieldDescription className={HINT_CLASS}>
          Long tool results are cut to head + tail and the full text is written to a thread file;
          the model reads it back only when it needs the omitted middle.
        </FieldDescription>
        <div className="grid grid-cols-2 gap-2.5">
          <ContextNumber
            control={control}
            name="toolOutputMaxChars"
            label="Spill after (chars)"
            description="Tool results longer than this are cut to head + tail. Blank = 30000 chars."
            placeholder={String(DEFAULT_TOOL_OUTPUT_MAX_CHARS)}
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="toolOutputHeadChars"
            label="Keep head"
            description="Characters kept from the start of a spilled result. Blank = 8000 chars."
            placeholder={String(DEFAULT_TOOL_OUTPUT_HEAD_CHARS)}
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="toolOutputTailChars"
            label="Keep tail"
            description="Characters kept from the end of a spilled result. Blank = 8000 chars."
            placeholder={String(DEFAULT_TOOL_OUTPUT_TAIL_CHARS)}
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
        </div>
        <RedactSecretsToggle control={control} idPrefix={idPrefix} onCommit={onCommit} />
      </FieldSet>
      <FieldSet className="gap-2.5">
        <FieldLegend variant="label" className="text-muted-foreground text-xs">
          Estimation & retries
        </FieldLegend>
        <UsageAnchorToggle control={control} idPrefix={idPrefix} onCommit={onCommit} />
        <div className="grid grid-cols-2 gap-2.5">
          <ContextNumber
            control={control}
            name="ctxLengthCutContinuations"
            label="Length-cut continuations (0 = off)"
            description="Retries with a continuation message when output is cut by the token limit. 0 stops immediately. Default 2."
            placeholder="2"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="providerRetryAttempts"
            label="Provider retry attempts"
            description="Total attempts including the first request for transient provider errors (429, 5xx). 1 = no retries; blank = the full backoff schedule (6 retries)."
            placeholder="6"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
        </div>
      </FieldSet>
      <FieldSet className="gap-2.5">
        <FieldLegend variant="label" className="text-muted-foreground text-xs">
          Model rate limits
        </FieldLegend>
        <FieldDescription className={HINT_CLASS}>
          When set, replaces the model&apos;s rate limits entirely.
        </FieldDescription>
        <div className="grid grid-cols-2 gap-2.5">
          <ContextNumber
            control={control}
            name="modelLimitRpm"
            label="Requests/min"
            description="Max model requests per minute allowed by this instance."
            placeholder="60"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="modelLimitRpd"
            label="Requests/day"
            description="Max model requests per day allowed by this instance."
            placeholder="1000"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="modelLimitTpm"
            label="Tokens/min"
            description="Max tokens per minute allowed by this instance."
            placeholder="100000"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
          <ContextNumber
            control={control}
            name="modelLimitTpd"
            label="Tokens/day"
            description="Max tokens per day allowed by this instance."
            placeholder="1000000"
            idPrefix={idPrefix}
            onCommit={onCommit}
          />
        </div>
      </FieldSet>
    </>
  );
}
function FallbackModelsField({
  control,
  idPrefix,
  orgId,
}: {
  control: AgentFieldsControl;
  idPrefix: string;
  orgId: string;
}) {
  const providers = useQuery(providersQuery(orgId)).data ?? [];
  return (
    <Controller
      control={control}
      name="fallbackModels"
      render={({ field }) => {
        const list = field.value ?? [];
        return (
          <FieldSet className="gap-2.5" data-testid={`${idPrefix}-fallback-models`}>
            <FieldLegend variant="label" className="text-muted-foreground text-xs">
              Model fallbacks
            </FieldLegend>
            <FieldDescription className={HINT_CLASS}>
              Tried in order after the node model when a model call fails.
            </FieldDescription>
            {list.map((ref, index) => (
              <div key={`${ref.provider}/${ref.model}`} className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <ModelSelect
                    id={`${idPrefix}-fallback-${index}`}
                    orgId={orgId}
                    value={modelIdOfRef(ref, providers)}
                    unmatchedLabel={`${ref.provider} / ${ref.model} — not attached`}
                    onChange={(next) => {
                      const mapped = next ? refOfModelId(next, providers) : undefined;
                      if (!mapped) {
                        return;
                      }
                      const updated = [...list];
                      updated[index] = mapped;
                      field.onChange(dedupeFallbacks(updated));
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => field.onChange(list.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
            ))}
            <ModelSelect
              id={`${idPrefix}-fallback-add`}
              orgId={orgId}
              value={null}
              disabled={list.length >= 10}
              emptyLabel={
                list.length >= 10 ? 'At most 10 fallback models' : 'Add fallback model...'
              }
              onChange={(next) => {
                const mapped = next ? refOfModelId(next, providers) : undefined;
                if (!mapped) {
                  return;
                }
                field.onChange(dedupeFallbacks([...list, mapped]));
              }}
            />
          </FieldSet>
        );
      }}
    />
  );
}
function dedupeFallbacks(
  refs: Array<{ provider: string; model: string }>,
): Array<{ provider: string; model: string }> {
  const seen = new Set<string>();
  const out: Array<{ provider: string; model: string }> = [];
  for (const ref of refs) {
    const key = `${ref.provider}\u0000${ref.model}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(ref);
  }
  return out;
}
