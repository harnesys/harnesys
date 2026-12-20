import {
  ALIBABA_DEFAULT_URL,
  DECISIONS_MAX_QUESTIONS_PER_REQUEST,
  GROQ_DEFAULT_URL,
  MISTRAL_DEFAULT_URL,
  OPENROUTER_DEFAULT_URL,
  QWEN_DEFAULT_URL,
  TOGETHER_DEFAULT_URL,
  XIAOMI_DEFAULT_URL,
  ZAI_DEFAULT_URL,
} from '../constants.ts';
import type { ModelKind } from '../ports/models.ts';
import type { DecisionQuestionType } from './decision.ts';

export type CapabilityMechanism =
  | 'sdk'
  | 'oai'
  | 'mistral'
  | 'dashscope'
  | 'openrouter'
  | 'typesafe'
  | 'none';

export const DRIVER_CAPABILITIES: Record<
  string,
  Partial<Record<ModelKind, CapabilityMechanism>>
> = {
  openai: { image: 'sdk', speech: 'sdk', transcription: 'sdk' },
  'openai-compatible': { image: 'oai', speech: 'oai', transcription: 'oai' },
  openrouter: { image: 'oai', speech: 'oai', transcription: 'oai', decision: 'openrouter' },
  groq: { speech: 'oai', transcription: 'oai' },
  together: { image: 'oai' },
  zai: { image: 'oai', speech: 'oai', transcription: 'oai' },
  xiaomi: { speech: 'oai', transcription: 'oai' },
  mistral: { speech: 'mistral', transcription: 'oai' },
  alibaba: { image: 'dashscope', decision: 'typesafe' },
  qwen: { image: 'dashscope', decision: 'typesafe' },
};

export function driverMechanism(driver: string, kind: ModelKind): CapabilityMechanism {
  return DRIVER_CAPABILITIES[driver]?.[kind] ?? 'none';
}

export interface DecisionCapabilities {
  mechanism: CapabilityMechanism;
  questionTypes: readonly DecisionQuestionType[];
  imageState: boolean;
  maxQuestionsPerRequest: number;
}

const DECISION_QUESTION_TYPES_BY_MECHANISM: Record<
  CapabilityMechanism,
  readonly DecisionQuestionType[]
> = {
  openrouter: ['boolean', 'choice', 'score'],
  typesafe: ['boolean', 'choice', 'score', 'box'],
  sdk: [],
  oai: [],
  mistral: [],
  dashscope: [],
  none: [],
};

export function decisionCapabilities(driver: string): DecisionCapabilities {
  const mechanism = driverMechanism(driver, 'decision');
  return {
    mechanism,
    questionTypes: DECISION_QUESTION_TYPES_BY_MECHANISM[mechanism],
    imageState: mechanism === 'openrouter' || mechanism === 'typesafe',
    maxQuestionsPerRequest: DECISIONS_MAX_QUESTIONS_PER_REQUEST,
  };
}

export interface ImageParameterCapabilities {
  sizes: readonly string[];
  negativePrompt: boolean;
  seed: boolean;
}

const GPT_IMAGE_SIZES: readonly string[] = ['1024x1024', '1024x1536', '1536x1024', 'auto'];
const DALL_E_3_SIZES: readonly string[] = ['1024x1024', '1024x1792', '1792x1024'];

function sdkImageSizes(model: string): readonly string[] {
  if (model.startsWith('gpt-image')) {
    return GPT_IMAGE_SIZES;
  }
  if (model === 'dall-e-3') {
    return DALL_E_3_SIZES;
  }
  return [];
}

export function imageCapabilities(driver: string, model: string): ImageParameterCapabilities {
  const mechanism = driverMechanism(driver, 'image');
  if (mechanism === 'dashscope') {
    return { sizes: [], negativePrompt: true, seed: true };
  }
  if (mechanism === 'sdk') {
    return { sizes: sdkImageSizes(model), negativePrompt: false, seed: false };
  }
  return { sizes: [], negativePrompt: false, seed: false };
}

export const DRIVER_API_BASE_URLS: Record<string, string> = {
  openrouter: OPENROUTER_DEFAULT_URL,
  groq: GROQ_DEFAULT_URL,
  together: TOGETHER_DEFAULT_URL,
  zai: ZAI_DEFAULT_URL,
  xiaomi: XIAOMI_DEFAULT_URL,
  mistral: MISTRAL_DEFAULT_URL,
  alibaba: ALIBABA_DEFAULT_URL,
  qwen: QWEN_DEFAULT_URL,
};

export function resolveApiBaseUrl(driver: string, apiUrl: string | undefined): string | undefined {
  if (apiUrl !== undefined && apiUrl !== '') {
    return apiUrl;
  }
  return DRIVER_API_BASE_URLS[driver];
}

export type StructuredOutputMechanism = 'json-schema' | 'json' | 'tool-call';

const STRUCTURED_OUTPUT_MECHANISMS: Record<string, StructuredOutputMechanism> = {
  openai: 'json-schema',
  'openai-compatible': 'json-schema',
  anthropic: 'json-schema',
  google: 'json-schema',
  deepseek: 'json-schema',
  xai: 'json-schema',
  mistral: 'json-schema',
  alibaba: 'json-schema',
  qwen: 'json-schema',
  moonshot: 'json-schema',
  kimi: 'json-schema',
  minimax: 'json-schema',
  openrouter: 'json-schema',
  groq: 'json-schema',
  together: 'json-schema',
  cerebras: 'json-schema',
  nvidia: 'json-schema',
  zai: 'json-schema',
  xiaomi: 'json-schema',
  ollama: 'json',
  'ollama-cloud': 'json',
};

/** How a driver accepts structured JSON output when the model call has a schema. */
export function structuredOutputMechanism(driver: string): StructuredOutputMechanism {
  return STRUCTURED_OUTPUT_MECHANISMS[driver] ?? 'tool-call';
}

/** Ordered fallback chain: native schema -> JSON mode -> forced tool call. */
export function structuredOutputFallbackChain(
  driver: string,
  preferred?: StructuredOutputMechanism,
): StructuredOutputMechanism[] {
  const first = preferred ?? structuredOutputMechanism(driver);
  const order: StructuredOutputMechanism[] = ['json-schema', 'json', 'tool-call'];
  const index = order.indexOf(first);
  return index <= 0 ? order : order.slice(index);
}
