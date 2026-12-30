import {
  PROMPT_ENHANCE_DELTA_EVENT,
  PROMPT_ENHANCE_DONE_EVENT,
  type PromptEnhanceDelta,
} from '@harnesys/studio-shared';
import { ApiError, apiUrl } from './client';
import { authenticatedFetch } from './session';
import { readSse } from './sse-read';

export async function enhancePrompt(
  orgId: string,
  text: string,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<{ prompt: string }> {
  const response = await authenticatedFetch(
    apiUrl(`/api/orgs/${encodeURIComponent(orgId)}/prompts/enhance`),
    {
      method: 'POST',
      headers: new Headers({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body: JSON.stringify({ text }),
      ...(signal ? { signal } : {}),
    },
  );
  if (!response.ok) {
    let message = response.statusText || 'Prompt enhancement failed';
    try {
      const body = (await response.json()) as { message?: string };
      if (body.message) {
        message = body.message;
      }
    } catch {
      // keep status text
    }
    throw new ApiError(response.status, message);
  }
  let result: { prompt: string } | null = null;
  for await (const frame of readSse(response)) {
    if (frame.event === PROMPT_ENHANCE_DELTA_EVENT) {
      onDelta((JSON.parse(frame.data) as PromptEnhanceDelta).text);
    } else if (frame.event === PROMPT_ENHANCE_DONE_EVENT) {
      result = JSON.parse(frame.data) as { prompt: string };
    } else if (frame.event === 'error') {
      const body = JSON.parse(frame.data) as { message?: string };
      throw new ApiError(502, body.message ?? 'Prompt enhancement failed');
    }
  }
  if (result === null) {
    throw new ApiError(502, 'Prompt enhancement stream ended without a result');
  }
  return result;
}
