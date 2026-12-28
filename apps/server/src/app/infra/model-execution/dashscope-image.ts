import type { ModelBinding } from 'harnesys';
import {
  composeTimeoutSignal,
  getExternalTimeouts,
  readBoundedBytes,
  readBoundedText,
  resolveApiBaseUrl,
} from 'harnesys';
import type {
  ImageGenerationInput,
  ImageGenerationResult,
} from '../../domain/model-execution/image.port.ts';
import {
  checkPublicEgress,
  type DnsLookupFn,
  type EgressFetchImpl,
  fetchWithEgress,
} from '../http/egress-guard.ts';

const MULTIMODAL_GENERATION_PATH = '/services/aigc/multimodal-generation/generation';
const MAX_GENERATION_JSON_BYTES = 2 * 1024 * 1024;
const MAX_DOWNLOAD_IMAGE_BYTES = 25 * 1024 * 1024;

export interface DashScopeImageDeps {
  lookup?: DnsLookupFn;
  fetchImage?: EgressFetchImpl;
  maxImageBytes?: number;
}

interface DashScopeContentPart {
  image?: string;
}

interface DashScopeGenerationResponse {
  code?: string;
  message?: string;
  output?: {
    choices?: Array<{ message?: { content?: DashScopeContentPart[] } }>;
  };
}

export function dashScopeNativeBaseUrl(driver: string, apiUrl: string | undefined): string {
  const compatibleUrl = resolveApiBaseUrl(driver, apiUrl);
  if (compatibleUrl === undefined) {
    throw new Error('dashscope image generation requires an api url on the provider');
  }
  return `${new URL(compatibleUrl).origin}/api/v1`;
}

function firstImageUrl(payload: DashScopeGenerationResponse | undefined): string | undefined {
  for (const choice of payload?.output?.choices ?? []) {
    for (const part of choice.message?.content ?? []) {
      if (typeof part.image === 'string') {
        return part.image;
      }
    }
  }
  return undefined;
}

function parseJsonPayload(raw: string): DashScopeGenerationResponse | undefined {
  try {
    return JSON.parse(raw) as DashScopeGenerationResponse;
  } catch {
    return undefined;
  }
}

export async function generateDashScopeImage(
  binding: ModelBinding,
  input: ImageGenerationInput,
  deps: DashScopeImageDeps = {},
): Promise<ImageGenerationResult> {
  const signal = composeTimeoutSignal(
    input.signal,
    input.timeoutMs ?? getExternalTimeouts().mediaMs,
  );
  const url = `${dashScopeNativeBaseUrl(binding.driver, binding.apiUrl)}${MULTIMODAL_GENERATION_PATH}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      ...binding.headers,
      authorization: `Bearer ${binding.apiKey ?? ''}`,
      'content-type': 'application/json',
      connection: 'close',
    },
    body: JSON.stringify({
      model: binding.model.name,
      input: { messages: [{ role: 'user', content: [{ text: input.prompt }] }] },
      parameters: {
        ...(input.size === undefined ? {} : { size: input.size.replace('x', '*') }),
        ...(input.negativePrompt === undefined ? {} : { negative_prompt: input.negativePrompt }),
        ...(input.seed === undefined ? {} : { seed: input.seed }),
      },
    }),
    signal,
  });
  const rawPayload = await readBoundedText(response, MAX_GENERATION_JSON_BYTES).catch(
    () => undefined,
  );
  const payload = rawPayload === undefined ? undefined : parseJsonPayload(rawPayload);
  if (!response.ok || payload?.code !== undefined) {
    const reason = payload?.code ?? `http ${response.status}`;
    const detail = payload?.message === undefined ? '' : ` — ${payload.message}`;
    throw new Error(`dashscope image generation failed: ${reason}${detail}`);
  }
  const imageUrl = firstImageUrl(payload);
  if (imageUrl === undefined) {
    throw new Error('dashscope image generation returned no image');
  }
  const image = await fetchWithEgress(
    imageUrl,
    { headers: { connection: 'close' }, signal },
    {
      validate: (target) => checkPublicEgress(target, { allowHttp: false, lookup: deps.lookup }),
      fetchImpl: deps.fetchImage,
    },
  );
  if (!image.ok) {
    await image.body?.cancel().catch(() => undefined);
    throw new Error(`dashscope image download failed: http ${image.status}`);
  }
  const bytes = await readBoundedBytes(image, deps.maxImageBytes ?? MAX_DOWNLOAD_IMAGE_BYTES);
  return {
    base64: Buffer.from(bytes).toString('base64'),
    mimeType: image.headers.get('content-type') ?? 'image/png',
    usage: { images: 1 },
  };
}
