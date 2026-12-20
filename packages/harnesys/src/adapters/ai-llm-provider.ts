import { createAlibaba } from '@ai-sdk/alibaba';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createMiniMax } from '@ai-sdk/minimax';
import { createMistral } from '@ai-sdk/mistral';
import { createMoonshotAI } from '@ai-sdk/moonshotai';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createXai } from '@ai-sdk/xai';
import pkg from '../../package.json' with { type: 'json' };
import {
  CEREBRAS_DEFAULT_URL,
  GROQ_DEFAULT_URL,
  NVIDIA_DEFAULT_URL,
  OLLAMA_CLOUD_DEFAULT_URL,
  OLLAMA_DEFAULT_URL,
  OPENROUTER_DEFAULT_URL,
  TOGETHER_DEFAULT_URL,
  ZAI_DEFAULT_URL,
} from '../constants.ts';
import type { ModelBinding } from '../ports/models.ts';

const APP_ID = 'Harnesys';
const APP_VERSION = pkg.version as string;

function withAppHeaders(
  headers: Record<string, string> | undefined,
  sessionId: string | undefined,
): Record<string, string> {
  const base: Record<string, string> = {
    'User-Agent': `${APP_ID.toLowerCase()}/${APP_VERSION}`,
    'X-Title': APP_ID,
  };
  if (sessionId !== undefined) {
    base['x-opencode-session'] = sessionId;
  }
  return { ...base, ...headers };
}

const REASONING_LEVELS = new Set([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'provider-default',
]);
const OPENAI_COMPATIBLE_DRIVERS = new Set([
  'openai-compatible',
  'xiaomi',
  'openrouter',
  'groq',
  'together',
  'cerebras',
  'nvidia',
  'zai',
  'ollama',
  'ollama-cloud',
]);
export interface GateModelInfo {
  architecture?: { input_modalities?: string[] };
}
export function mediaDeliveryGates(model: GateModelInfo): boolean {
  const modalities = model.architecture?.input_modalities;
  return !!modalities && modalities.map(String).includes('image');
}
export interface EffortStreamOptions {
  reasoning?: string;
  providerOptions?: Record<string, unknown>;
}
function reasoningOf(effort: string | undefined): string | undefined {
  if (!effort) {
    return undefined;
  }
  if (effort === 'max') {
    return 'xhigh';
  }
  return REASONING_LEVELS.has(effort) ? effort : undefined;
}
export function effortStreamOptions(
  binding: ModelBinding,
  effort: string | undefined,
): EffortStreamOptions {
  const out: EffortStreamOptions = {};
  const reasoning = reasoningOf(effort);
  if (reasoning !== undefined) {
    out.reasoning = reasoning;
  }
  if (effort === 'max' && OPENAI_COMPATIBLE_DRIVERS.has(binding.driver as string)) {
    out.providerOptions = { [binding.name]: { reasoningEffort: 'max' } };
  }
  return out;
}
export interface SdkProviderBundle {
  chat: (modelId: string) => unknown;
  embedding: (modelId: string) => unknown;
}

function unsupportedEmbedding(driver: string): (modelId: string) => unknown {
  return () => {
    throw Object.assign(new Error(`driver ${driver} does not provide embedding models`), {
      code: 'model_unresolved',
    });
  };
}

function openAiCompatibleBundle(
  binding: ModelBinding,
  headers: Record<string, string>,
  baseURL: string,
): SdkProviderBundle {
  const provider = createOpenAICompatible({
    baseURL,
    apiKey: binding.apiKey,
    headers,
    name: binding.name,
    includeUsage: true,
    supportsStructuredOutputs: true,
  } as never);
  return {
    chat: (modelId: string) => provider(modelId),
    embedding: (modelId: string) => provider.embeddingModel(modelId),
  };
}

function createSdkBundle(
  binding: ModelBinding,
  headers: Record<string, string>,
): SdkProviderBundle {
  const opts = {
    apiKey: binding.apiKey,
    baseURL: binding.apiUrl,
    headers,
  };
  const driver = binding.driver as string;
  switch (driver) {
    case 'openai': {
      const provider = createOpenAI(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.embedding(m),
      };
    }
    case 'openai-compatible':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? 'http://localhost');
    case 'anthropic': {
      const provider = createAnthropic(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.textEmbeddingModel(m),
      };
    }
    case 'google': {
      const provider = createGoogleGenerativeAI(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.embeddingModel(m),
      };
    }
    case 'mistral': {
      const provider = createMistral(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.embeddingModel(m),
      };
    }
    case 'xai': {
      const provider = createXai(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.textEmbeddingModel(m),
      };
    }
    case 'minimax': {
      const provider = createMiniMax(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.textEmbeddingModel(m),
      };
    }
    case 'alibaba':
    case 'qwen': {
      const provider = createAlibaba(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.embeddingModel(m),
      };
    }
    case 'deepseek': {
      const provider = createDeepSeek(opts as never);
      return {
        chat: (m: string) => provider(m),
        embedding: (m: string) => provider.textEmbeddingModel(m),
      };
    }
    case 'moonshot':
    case 'kimi': {
      const provider = createMoonshotAI(opts as never);
      return { chat: (m: string) => provider(m), embedding: unsupportedEmbedding(driver) };
    }
    case 'xiaomi':
      return openAiCompatibleBundle(
        binding,
        headers,
        binding.apiUrl ?? 'https://api.xiaomimimo.com/v1',
      );
    case 'openrouter':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? OPENROUTER_DEFAULT_URL);
    case 'groq':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? GROQ_DEFAULT_URL);
    case 'together':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? TOGETHER_DEFAULT_URL);
    case 'cerebras':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? CEREBRAS_DEFAULT_URL);
    case 'nvidia':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? NVIDIA_DEFAULT_URL);
    case 'zai':
      return openAiCompatibleBundle(binding, headers, binding.apiUrl ?? ZAI_DEFAULT_URL);
    case 'ollama':
      return openAiCompatibleBundle(
        binding,
        headers,
        ollamaChatBase(binding.apiUrl, OLLAMA_DEFAULT_URL),
      );
    case 'ollama-cloud':
      return openAiCompatibleBundle(
        binding,
        headers,
        ollamaChatBase(binding.apiUrl, OLLAMA_CLOUD_DEFAULT_URL),
      );
    default:
      throw Object.assign(new Error(`unsupported driver ${driver}`), {
        code: 'model_unresolved',
      });
  }
}

export function buildProvider(
  binding: ModelBinding,
  sessionId?: string,
): (modelId: string) => unknown {
  return createSdkBundle(binding, withAppHeaders(binding.headers, sessionId)).chat;
}

export function buildEmbeddingModel(binding: ModelBinding, sessionId?: string): unknown {
  const bundle = createSdkBundle(binding, withAppHeaders(binding.headers, sessionId));
  return bundle.embedding(binding.model.name);
}
function ollamaChatBase(apiUrl: string | undefined, fallback: string): string {
  const base = (apiUrl ?? fallback).replace(/\/+$/, '');
  return base.endsWith('/v1') ? base : `${base}/v1`;
}
