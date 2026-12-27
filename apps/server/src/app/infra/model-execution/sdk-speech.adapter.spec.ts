import { describe, expect, test } from 'bun:test';
import type { ModelBinding } from 'harnesys';
import { SdkSpeechAdapter } from './sdk-speech.adapter.ts';

const PCM_BYTES = new Uint8Array([0, 0, 1, 0, 2, 0, 3, 0]);

function bindingOf(sampleRate: number | undefined): ModelBinding {
  return {
    name: 'compatible',
    driver: 'openai-compatible',
    apiUrl: 'https://speech.example.com/v1',
    enabled: true,
    model: {
      name: 'tts-1',
      kind: 'speech',
      speech: {
        responseFormat: 'pcm',
        ...(sampleRate === undefined ? {} : { sampleRate }),
      },
    },
  };
}

async function synthesizeWav(
  sampleRate: number | undefined,
  contentType: string,
): Promise<DataView> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(PCM_BYTES, {
        status: 200,
        headers: { 'content-type': contentType },
      }),
    { preconnect: () => {} },
  );
  try {
    const result = await new SdkSpeechAdapter().synthesize(bindingOf(sampleRate), { text: 'hi' });
    expect(result.mimeType).toBe('audio/wav');
    return new DataView(result.audio.buffer, result.audio.byteOffset, result.audio.byteLength);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('SdkSpeechAdapter PCM sample rate', () => {
  test('uses the configured speech.sampleRate when the response content type has none', async () => {
    const wav = await synthesizeWav(16000, 'audio/pcm');
    expect(wav.getUint32(24, true)).toBe(16000);
  });

  test('prefers the content-type rate over the configured sample rate', async () => {
    const wav = await synthesizeWav(16000, 'audio/pcm; rate=8000');
    expect(wav.getUint32(24, true)).toBe(8000);
  });

  test('falls back to 24000 when neither configured nor response rate is present', async () => {
    const wav = await synthesizeWav(undefined, 'audio/pcm');
    expect(wav.getUint32(24, true)).toBe(24000);
  });
});
