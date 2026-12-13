import type { Modality } from '@harnesys/studio-shared';
import {
  AudioLinesIcon,
  BracesIcon,
  BrainIcon,
  DatabaseIcon,
  FileIcon,
  ImageIcon,
  RadioIcon,
  TypeIcon,
  VideoIcon,
  WrenchIcon,
} from 'lucide-react';
import { type Control, Controller, type FieldPath, useWatch } from 'react-hook-form';
import { cn } from '@/shared/lib/utils';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import {
  type AddModelInput,
  type AddModelOutput,
  isDecisionKind,
  isEmbedKind,
  isSupportedKind,
  type ModelFieldsInput,
  type ModelFieldsOutput,
  usesModelConcurrency,
} from '../model/model-fields';
import {
  EFFORT_ITEMS,
  FEATURE_ITEMS,
  KIND_ITEMS,
  MODALITY_ITEMS,
  toggleItem,
} from '../model/model-items';
import { RateLimitSettings } from './model-rate-limit-fields';
import { SpeechSettings } from './model-speech-fields';

const MODALITY_ICONS = {
  text: TypeIcon,
  image: ImageIcon,
  audio: AudioLinesIcon,
  video: VideoIcon,
  file: FileIcon,
} as const;
const FEATURE_ICONS = {
  tools: WrenchIcon,
  structured: BracesIcon,
  streaming: RadioIcon,
  reasoning: BrainIcon,
  cache: DatabaseIcon,
} as const;
const MODALITY_ON = {
  text: 'bg-sky-500/15 text-sky-500',
  image: 'bg-emerald-500/15 text-emerald-500',
  audio: 'bg-violet-500/15 text-violet-500',
  video: 'bg-orange-500/15 text-orange-500',
  file: 'bg-slate-500/15 text-slate-500',
} as const;
export function ModelFields({
  control,
  speechSource,
}: {
  control:
    | Control<ModelFieldsInput>
    | Control<ModelFieldsInput, unknown, ModelFieldsOutput>
    | Control<AddModelInput>
    | Control<AddModelInput, unknown, AddModelOutput>;
  speechSource?: { provider: string; model: string };
}) {
  const fields = control as Control<ModelFieldsInput>;
  const kind = useWatch({ control: fields, name: 'kind' }) ?? 'chat';
  const features = useWatch({ control: fields, name: 'features' }) ?? [];
  const hasReasoning = features.includes('reasoning');
  const embed = isEmbedKind(kind);
  const decision = isDecisionKind(kind);
  return (
    <>
      <Controller
        control={fields}
        name="kind"
        render={({ field }) => (
          <Field>
            <FieldLabel>Kind</FieldLabel>
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger className="w-full" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KIND_ITEMS.map((item) => (
                  <SelectItem
                    key={item.value}
                    value={item.value}
                    disabled={!isSupportedKind(item.value)}
                  >
                    {item.label}
                    {isSupportedKind(item.value) ? null : ' (soon)'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              {KIND_ITEMS.find((item) => item.value === kind)?.hint ??
                'Chat models power agents and completions.'}
              {isSupportedKind(kind) ? null : ' Not supported yet — attach is disabled.'}
              {embed || decision ? ' Chat-only settings stay hidden.' : null}
            </FieldDescription>
          </Field>
        )}
      />
      <Controller
        control={fields}
        name="description"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid || undefined}>
            <FieldLabel htmlFor="model-description">Description</FieldLabel>
            <Textarea
              id="model-description"
              placeholder="Model description or overview"
              className="min-h-20 resize-y text-xs leading-relaxed"
              aria-invalid={fieldState.invalid || undefined}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
            />
            {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
          </Field>
        )}
      />
      <LimitFields kind={kind} control={fields} />
      <RateLimitSettings control={fields} />
      {usesModelConcurrency(kind) ? <ConcurrencyField control={fields} /> : <ConcurrencyNotUsed />}
      {embed ? null : (
        <>
          <Controller
            control={fields}
            name="modalities"
            render={({ field }) => (
              <Field>
                <FieldLabel>Modalities</FieldLabel>
                <div className="overflow-hidden rounded-lg border">
                  <ModalityRow
                    label="Input"
                    value={field.value.input}
                    onChange={(input) => field.onChange({ ...field.value, input })}
                  />
                  <div className="border-t" />
                  {decision ? (
                    <DecisionOutputRow />
                  ) : (
                    <ModalityRow
                      label="Output"
                      value={field.value.output}
                      onChange={(output) => field.onChange({ ...field.value, output })}
                    />
                  )}
                </div>
              </Field>
            )}
          />
          {decision ? null : (
            <>
              <Controller
                control={fields}
                name="features"
                render={({ field }) => (
                  <Field>
                    <FieldLabel>Features</FieldLabel>
                    <div className="grid grid-cols-6 gap-2">
                      {FEATURE_ITEMS.map((item, index) => {
                        const Icon = FEATURE_ICONS[item.value];
                        const on = field.value.includes(item.value);
                        return (
                          <button
                            key={item.value}
                            type="button"
                            aria-pressed={on}
                            className={cn(
                              'inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2 text-xs transition-colors',
                              index < 3 ? 'col-span-2' : 'col-span-3',
                              on
                                ? 'bg-live/15 text-live'
                                : 'bg-muted/80 text-muted-foreground/70 hover:bg-muted hover:text-muted-foreground',
                            )}
                            onClick={() => field.onChange(toggleItem(field.value, item.value))}
                          >
                            <Icon className="size-3.5" />
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                )}
              />
              {hasReasoning ? (
                <Controller
                  control={fields}
                  name="effort"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel>Effort Levels</FieldLabel>
                      <div className="grid grid-cols-4 gap-1.5">
                        {EFFORT_ITEMS.map((item) => {
                          const on = field.value.includes(item.value);
                          return (
                            <button
                              key={item.value}
                              type="button"
                              aria-pressed={on}
                              className={cn(
                                'inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg px-2 font-mono text-xs transition-colors',
                                on
                                  ? 'bg-live/15 font-medium text-live'
                                  : 'bg-muted/80 text-muted-foreground/70 hover:bg-muted hover:text-muted-foreground',
                              )}
                              onClick={() => field.onChange(toggleItem(field.value, item.value))}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </Field>
                  )}
                />
              ) : null}
              {kind === 'speech' ? (
                <SpeechSettings control={fields} speechSource={speechSource} />
              ) : null}
            </>
          )}
        </>
      )}
    </>
  );
}
function LimitFields({ kind, control }: { kind: string; control: Control<ModelFieldsInput> }) {
  if (isEmbedKind(kind)) {
    return <EmbedLimits control={control} />;
  }
  if (isDecisionKind(kind)) {
    return <DecisionLimits control={control} />;
  }
  return <ChatLimits control={control} />;
}
function EmbedLimits({ control }: { control: Control<ModelFieldsInput> }) {
  return (
    <>
      <AmountField
        control={control}
        name="context_length"
        label="Max input tokens"
        placeholder="8192"
      />
      <FieldDescription>USD / 1 token for embeddings</FieldDescription>
      <AmountField control={control} name="input" label="Price / token" placeholder="0.00002" />
    </>
  );
}
function ChatLimits({ control }: { control: Control<ModelFieldsInput> }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <AmountField control={control} name="context_length" label="Context" placeholder="128000" />
        <AmountField control={control} name="maxOutput" label="Max Output" placeholder="16384" />
      </div>
      <FieldDescription>USD / 1 token (e.g. 0.0000025)</FieldDescription>
      <div className="grid grid-cols-3 gap-4">
        <AmountField
          control={control}
          name="cacheRead"
          label="Input (Cache Hit)"
          placeholder="0.0000005"
        />
        <AmountField control={control} name="input" label="Input (Prompt)" placeholder="0.000002" />
        <AmountField
          control={control}
          name="output"
          label="Output (Completion)"
          placeholder="0.000008"
        />
      </div>
    </>
  );
}
function DecisionLimits({ control }: { control: Control<ModelFieldsInput> }) {
  return (
    <>
      <AmountField control={control} name="context_length" label="Context" placeholder="128000" />
      <FieldDescription>USD / 1 token (e.g. 0.0000025)</FieldDescription>
      <div className="grid grid-cols-3 gap-4">
        <AmountField
          control={control}
          name="cacheRead"
          label="Input (Cache Hit)"
          placeholder="0.0000005"
        />
        <AmountField control={control} name="input" label="Input (Prompt)" placeholder="0.000002" />
        <AmountField control={control} name="output" label="Output (Completion)" placeholder="0" />
      </div>
      <FieldDescription>
        Bailian decision models need the workspace API URL in the provider settings, in the form
        https://&#123;WorkspaceId&#125;.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1
      </FieldDescription>
    </>
  );
}
function AmountField({
  control,
  name,
  label,
  placeholder,
}: {
  control: Control<ModelFieldsInput>;
  name: FieldPath<ModelFieldsInput>;
  label: string;
  placeholder?: string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid || undefined}>
          <FieldLabel htmlFor={`model-${name}`}>{label}</FieldLabel>
          <Input
            id={`model-${name}`}
            className="font-mono"
            inputMode="decimal"
            placeholder={placeholder}
            aria-invalid={fieldState.invalid || undefined}
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={field.onChange}
            onBlur={field.onBlur}
            name={field.name}
            ref={field.ref}
          />
          {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
        </Field>
      )}
    />
  );
}
function ConcurrencyField({ control }: { control: Control<ModelFieldsInput> }) {
  return (
    <Controller
      control={control}
      name="maxConcurrent"
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid || undefined}>
          <FieldLabel htmlFor="model-maxConcurrent">Concurrent requests</FieldLabel>
          <Input
            id="model-maxConcurrent"
            className="max-w-40 font-mono"
            inputMode="numeric"
            placeholder="Unlimited"
            aria-invalid={fieldState.invalid || undefined}
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={field.onChange}
            onBlur={field.onBlur}
            name={field.name}
            ref={field.ref}
          />
          <FieldDescription>
            Caps in-flight completion requests for this model. The effective limit is the lower of
            the provider and model values. Blank means unlimited.
          </FieldDescription>
          {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
        </Field>
      )}
    />
  );
}
function ConcurrencyNotUsed() {
  return (
    <Field>
      <FieldLabel>Concurrent requests</FieldLabel>
      <FieldDescription>
        Chat and decision models only — other kinds never pass through the concurrency gate.
      </FieldDescription>
    </Field>
  );
}
function DecisionOutputRow() {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="text-muted-foreground text-sm">Output</span>
      <span className="rounded-md bg-muted/80 px-2 py-1 font-medium text-[11px] text-muted-foreground">
        Decisions
      </span>
    </div>
  );
}
function ModalityRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Modality[];
  onChange: (next: Modality[]) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="text-muted-foreground text-sm">{label}</span>
      <div className="flex items-center gap-1.5">
        {MODALITY_ITEMS.map((item) => {
          const Icon = MODALITY_ICONS[item.value];
          const on = value.includes(item.value);
          return (
            <Tooltip key={item.value}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={item.label}
                    aria-pressed={on}
                    className={cn(
                      'inline-flex size-8 items-center justify-center rounded-lg transition-colors',
                      on
                        ? MODALITY_ON[item.value]
                        : 'bg-muted/80 text-muted-foreground/45 hover:bg-muted hover:text-muted-foreground',
                    )}
                    onClick={() => onChange(toggleItem(value, item.value))}
                  />
                }
              >
                <Icon className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent>{item.label}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
