import type { ProviderPublic } from '@harnesys/studio-shared';
import type { AgentGenerationField } from './agent-fields.ts';
import { generationFieldVisible, modelSupportedParameters } from './agent-model-info.ts';

export interface GenerationSliderSpec {
  name: AgentGenerationField;
  label: string;
  min: number;
  max: number;
  step: number;
  fallback: number;
  format: (value: number) => string;
}
export interface GenerationLimitSpec {
  name: AgentGenerationField;
  label: string;
  placeholder: string;
}
export const GENERATION_SLIDERS: GenerationSliderSpec[] = [
  {
    name: 'temperature',
    label: 'Temperature',
    min: 0,
    max: 2,
    step: 0.01,
    fallback: 1,
    format: (value) => value.toFixed(2),
  },
  {
    name: 'topP',
    label: 'Top P',
    min: 0,
    max: 1,
    step: 0.01,
    fallback: 1,
    format: (value) => value.toFixed(2),
  },
  {
    name: 'frequencyPenalty',
    label: 'Frequency',
    min: -2,
    max: 2,
    step: 0.01,
    fallback: 0,
    format: (value) => value.toFixed(2),
  },
  {
    name: 'presencePenalty',
    label: 'Presence',
    min: -2,
    max: 2,
    step: 0.01,
    fallback: 0,
    format: (value) => value.toFixed(2),
  },
];
export const GENERATION_LIMITS: GenerationLimitSpec[] = [
  { name: 'contextWindowTokens', label: 'Context window', placeholder: '' },
  { name: 'maxTokens', label: 'Max tokens', placeholder: '' },
  { name: 'seed', label: 'Seed', placeholder: '42' },
];
export { modelLimits as modelBounds } from '@/shared/lib/model-limits';
export function generationDefaults(
  modelId: string | null | undefined,
  providers: ProviderPublic[],
): Partial<Record<AgentGenerationField, string>> {
  const supported = modelSupportedParameters(modelId, providers);
  const out: Partial<Record<AgentGenerationField, string>> = {};
  for (const spec of GENERATION_SLIDERS) {
    if (generationFieldVisible(supported, spec.name)) {
      out[spec.name] = spec.format(spec.fallback);
    }
  }
  return out;
}
