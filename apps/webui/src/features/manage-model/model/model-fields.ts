import {
  type DiscoveredModel,
  EFFORTS,
  type Effort,
  MODALITIES,
  MODEL_FEATURES,
  MODEL_KINDS,
  type ModelArchitecture,
  type ModelFeature,
  type ModelKind,
  type ModelPricing,
  type ModelRateLimits,
  type ModelRecord,
  type ModelTopProvider,
  type ProviderModelPublic,
  type SpeechConfig,
  withChatGenerationParameters,
} from '@harnesys/studio-shared';
import { z } from 'zod';
import {
  fieldText,
  optionalAmount,
  optionalPositiveInt,
  optionalPrice,
  priceText,
} from './model-field-values';
import { resolveModelKind } from './model-items';
import {
  emptyRateLimitFields,
  rateLimitFieldsFrom,
  rateLimitsSchema,
  toRateLimits,
} from './model-rate-limit-fields';
import {
  emptySpeechFields,
  speechFieldsFrom,
  speechSchema,
  toSpeechConfig,
} from './model-speech-fields';

export const modelFieldsSchema = z
  .object({
    kind: z.enum(MODEL_KINDS),
    description: z.string().optional(),
    context_length: optionalAmount,
    maxOutput: optionalAmount,
    cacheRead: optionalPrice,
    input: optionalPrice,
    output: optionalPrice,
    maxConcurrent: optionalPositiveInt,
    modalities: z.object({
      input: z.array(z.enum(MODALITIES)),
      output: z.array(z.enum(MODALITIES)),
    }),
    features: z.array(z.enum(MODEL_FEATURES)),
    effort: z.array(z.enum(EFFORTS)),
    defaultEffort: z.enum(EFFORTS).optional(),
    reasoningMandatory: z.boolean().optional(),
    speech: speechSchema,
    rateLimits: rateLimitsSchema,
  })
  .superRefine((value, ctx) => {
    if (isEmbedKind(value.kind)) {
      const hasExtra = value.output !== undefined || value.cacheRead !== undefined;
      if (hasExtra && value.input === undefined) {
        ctx.addIssue({ code: 'custom', path: ['input'], message: 'Required when pricing is set' });
      }
      return;
    }
    if (isDecisionKind(value.kind)) {
      const hasCost = value.output !== undefined || value.cacheRead !== undefined;
      if (hasCost && value.input === undefined) {
        ctx.addIssue({ code: 'custom', path: ['input'], message: 'Required when pricing is set' });
      }
      return;
    }
    const hasCost =
      value.input !== undefined || value.output !== undefined || value.cacheRead !== undefined;
    if (!hasCost) {
      return;
    }
    if (value.input === undefined) {
      ctx.addIssue({ code: 'custom', path: ['input'], message: 'Required with output' });
    }
    if (value.output === undefined) {
      ctx.addIssue({ code: 'custom', path: ['output'], message: 'Required with input' });
    }
  });
export const addModelSchema = modelFieldsSchema.and(
  z.object({
    name: z.string().trim().min(1, 'Name required'),
  }),
);
export type ModelFieldsInput = z.input<typeof modelFieldsSchema>;
export type ModelFieldsOutput = z.output<typeof modelFieldsSchema>;
export type AddModelInput = z.input<typeof addModelSchema>;
export type AddModelOutput = z.output<typeof addModelSchema>;
export interface ModelFieldsDraft {
  id?: string;
  name?: string;
  description?: string;
  context_length?: number;
  architecture?: ModelArchitecture;
  pricing?: ModelPricing;
  top_provider?: ModelTopProvider;
  supported_parameters?: string[];
  effort?: Effort[];
  defaultEffort?: Effort;
  reasoningMandatory?: boolean;
  speech?: SpeechConfig;
  rateLimits?: ModelRateLimits;
  maxConcurrent?: number;
}
export type ModelEditorDraft = ModelFieldsDraft & {
  kind: ModelKind;
};
export function emptyModelFields(kind: ModelKind = 'chat'): ModelFieldsInput {
  return {
    kind,
    description: '',
    context_length: '',
    maxOutput: '',
    cacheRead: '',
    input: '',
    output: '',
    maxConcurrent: '',
    modalities: { input: [], output: [] },
    features: [],
    effort: [],
    defaultEffort: undefined,
    reasoningMandatory: undefined,
    speech: emptySpeechFields(),
    rateLimits: emptyRateLimitFields(),
  };
}
export { isSupportedKind, resolveModelKind } from './model-items';
export function isEmbedKind(kind: string | undefined): boolean {
  return kind === 'embed';
}
export function isDecisionKind(kind: string | undefined): boolean {
  return kind === 'decision';
}
export function usesModelConcurrency(kind: string | undefined): boolean {
  return kind === 'chat' || kind === 'decision';
}
export function metadataFromModel(
  model?: ProviderModelPublic | ModelRecord,
): ModelFieldsDraft | undefined {
  if (!model) {
    return undefined;
  }
  if ('metadata' in model && model.metadata && typeof model.metadata === 'object') {
    return model.metadata as ModelFieldsDraft;
  }
  return model as ModelFieldsDraft;
}
export function modelFieldsFrom(row: {
  stored?: ProviderModelPublic | ModelRecord;
  found?: DiscoveredModel;
}): ModelFieldsInput {
  const fields = mergeFields(row.found, metadataFromModel(row.stored));
  const defaultEffort =
    fields.defaultEffort !== undefined && fields.effort?.includes(fields.defaultEffort)
      ? fields.defaultEffort
      : undefined;
  const storedKind =
    row.stored && 'kind' in row.stored && typeof row.stored.kind === 'string'
      ? row.stored.kind
      : undefined;
  const kind = resolveModelKind(storedKind ?? row.found?.kind);
  const outputModalities = isDecisionKind(kind)
    ? []
    : (fields.architecture?.output_modalities ?? []);
  return {
    kind,
    description: fields.description ?? '',
    context_length: fieldText(fields.context_length ?? fields.top_provider?.context_length),
    maxOutput: fieldText(fields.top_provider?.max_completion_tokens),
    cacheRead: priceText(fields.pricing?.input_cache_read),
    input: priceText(fields.pricing?.prompt),
    output: priceText(fields.pricing?.completion),
    maxConcurrent: usesModelConcurrency(kind) ? fieldText(fields.maxConcurrent) : '',
    modalities: {
      input: fields.architecture?.input_modalities ?? [],
      output: outputModalities,
    },
    features: featuresFrom(fields),
    effort: fields.effort ?? [],
    defaultEffort,
    reasoningMandatory: fields.reasoningMandatory,
    speech: speechFieldsFrom(fields.speech),
    rateLimits: rateLimitFieldsFrom(fields.rateLimits),
  };
}
export function mergeFields(base?: ModelFieldsDraft, extra?: ModelFieldsDraft): ModelFieldsDraft {
  return {
    id: extra?.id ?? base?.id,
    name: extra?.name ?? base?.name,
    description: extra?.description ?? base?.description,
    context_length: extra?.context_length ?? base?.context_length,
    architecture: extra?.architecture ?? base?.architecture,
    pricing: extra?.pricing ?? base?.pricing,
    top_provider: extra?.top_provider ?? base?.top_provider,
    supported_parameters: extra?.supported_parameters ?? base?.supported_parameters,
    effort: extra?.effort ?? base?.effort,
    defaultEffort: extra?.defaultEffort ?? base?.defaultEffort,
    reasoningMandatory: extra?.reasoningMandatory ?? base?.reasoningMandatory,
    speech: extra?.speech ?? base?.speech,
    rateLimits: extra?.rateLimits ?? base?.rateLimits,
    maxConcurrent: extra?.maxConcurrent ?? base?.maxConcurrent,
  };
}
export function toModelDraft(values: ModelFieldsOutput): ModelFieldsDraft {
  const draft = fieldsDraft(values);
  const rateLimits = toRateLimits(values.rateLimits);
  return {
    ...draft,
    ...(values.kind === 'speech' ? { speech: toSpeechConfig(values.speech) } : {}),
    ...(rateLimits ? { rateLimits } : {}),
    ...(values.maxConcurrent !== undefined && usesModelConcurrency(values.kind)
      ? { maxConcurrent: values.maxConcurrent }
      : {}),
  };
}
export function toEditorDraft(values: ModelFieldsOutput): ModelEditorDraft {
  return { kind: values.kind, ...toModelDraft(values) };
}
export function fieldsDraft(values: ModelFieldsOutput): ModelFieldsDraft {
  if (isEmbedKind(values.kind)) {
    return toEmbedDraft(values);
  }
  if (isDecisionKind(values.kind)) {
    return toDecisionDraft(values);
  }
  return toChatDraft(values);
}
function toEmbedDraft(values: ModelFieldsOutput): ModelFieldsDraft {
  const pricing: ModelPricing | undefined =
    values.input !== undefined
      ? {
          prompt: String(values.input),
          completion: '0',
        }
      : undefined;
  const top_provider: ModelTopProvider | undefined =
    values.context_length !== undefined ? { context_length: values.context_length } : undefined;
  return {
    description: values.description ? values.description.trim() : undefined,
    context_length: values.context_length,
    top_provider,
    pricing,
  };
}
function toDecisionDraft(values: ModelFieldsOutput): ModelFieldsDraft {
  return {
    description: values.description ? values.description.trim() : undefined,
    context_length: values.context_length,
    top_provider:
      values.context_length !== undefined ? { context_length: values.context_length } : undefined,
    architecture: chatArchitecture(values),
    pricing: chatPricing(values),
  };
}
function toChatDraft(values: ModelFieldsOutput): ModelFieldsDraft {
  const hasReasoning = values.features.includes('reasoning');
  return {
    description: values.description ? values.description.trim() : undefined,
    context_length: values.context_length,
    top_provider: chatTopProvider(values),
    architecture: chatArchitecture(values),
    pricing: chatPricing(values),
    supported_parameters: withChatGenerationParameters(chatFeatureParams(values, hasReasoning)),
    effort: hasReasoning && values.effort.length > 0 ? values.effort : undefined,
    defaultEffort: chatDefaultEffort(values, hasReasoning),
    reasoningMandatory: hasReasoning ? values.reasoningMandatory : undefined,
  };
}
function chatFeatureParams(values: ModelFieldsOutput, hasReasoning: boolean): string[] {
  const featureParams: string[] = [];
  if (values.features.includes('tools')) {
    featureParams.push('tools');
  }
  if (values.features.includes('structured')) {
    featureParams.push('structured_outputs', 'response_format');
  }
  if (hasReasoning) {
    featureParams.push('reasoning', 'reasoning_effort');
  }
  return featureParams;
}
function chatPricing(values: ModelFieldsOutput): ModelPricing | undefined {
  if (values.input === undefined) {
    return undefined;
  }
  if (values.output === undefined && !isDecisionKind(values.kind)) {
    return undefined;
  }
  return {
    prompt: String(values.input),
    completion: values.output === undefined ? '0' : String(values.output),
    input_cache_read: values.cacheRead ? String(values.cacheRead) : undefined,
  };
}
function chatTopProvider(values: ModelFieldsOutput): ModelTopProvider | undefined {
  if (values.context_length === undefined && values.maxOutput === undefined) {
    return undefined;
  }
  return {
    context_length: values.context_length,
    max_completion_tokens: values.maxOutput,
  };
}
function chatArchitecture(values: ModelFieldsOutput): ModelArchitecture | undefined {
  if (values.modalities.input.length === 0 && values.modalities.output.length === 0) {
    return undefined;
  }
  return {
    input_modalities: values.modalities.input,
    output_modalities: isDecisionKind(values.kind) ? undefined : values.modalities.output,
  };
}
function chatDefaultEffort(values: ModelFieldsOutput, hasReasoning: boolean): Effort | undefined {
  if (!hasReasoning || values.defaultEffort === undefined) {
    return undefined;
  }
  return values.effort.includes(values.defaultEffort) ? values.defaultEffort : undefined;
}
function featuresFrom(fields: ModelFieldsDraft): ModelFeature[] {
  const features: ModelFeature[] = [];
  const params = fields.supported_parameters ?? [];
  if (params.includes('tools')) {
    features.push('tools');
  }
  if (params.includes('structured_outputs') || params.includes('response_format')) {
    features.push('structured');
  }
  if (
    params.includes('reasoning') ||
    params.includes('reasoning_effort') ||
    (fields.effort && fields.effort.length > 0)
  ) {
    features.push('reasoning');
  }
  if (fields.pricing?.input_cache_read || fields.pricing?.input_cache_write) {
    features.push('cache');
  }
  features.push('streaming');
  return features;
}
