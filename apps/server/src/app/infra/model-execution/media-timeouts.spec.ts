import { afterEach, describe, expect, test } from 'bun:test';
import { type ModelBinding, ResponseTooLargeError, resetExternalTimeouts } from 'harnesys';
import { EgressBlockedError } from '../http/egress-guard.ts';
import { generateDashScopeImage } from './dashscope-image.ts';
import { SdkImageAdapter } from './sdk-image.adapter.ts';
import { SdkSpeechAdapter } from './sdk-speech.adapter.ts';
import { SdkTranscriptionAdapter } from './sdk-transcription.adapter.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetExternalTimeouts();
});

const DASHSCOPE_BINDING: ModelBinding = {
  name: 'qwen',
  driver: 'qwen',
  apiKey: 'test-key',
  apiUrl: 'https://dashscope.example.test/compatible-mode/v1',
  enabled: true,
  model: { id: 'img-1', name: 'wanx2.1-t2i-turbo', kind: 'image' },
};

const OPENAI_IMAGE_BINDING: ModelBinding = {
  name: 'openai',
  driver: 'openai',
  apiKey: 'test-key',
  apiUrl: 'https://api.example.test/v1',
  enabled: true,
  model: { id: 'img-2', name: 'gpt-image-1', kind: 'image' },
};

const OPENAI_TRANSCRIPTION_BINDING: ModelBinding = {
  name: 'openai',
  driver: 'openai',
  apiKey: 'test-key',
  apiUrl: 'https://api.example.test/v1',
  enabled: true,
  model: { id: 'tr-1', name: 'whisper-1', kind: 'transcription' },
};

const SPEECH_BINDING: ModelBinding = {
  name: 'compatible',
  driver: 'openai-compatible',
  apiKey: 'test-key',
  apiUrl: 'https://speech.example.test/v1',
  enabled: true,
  model: { id: 'sp-1', name: 'tts-1', kind: 'speech' },
};

function stubDashScopeResponse(imageUrl: string): void {
  globalThis.fetch = Object.assign(
    async () =>
      new Response(
        JSON.stringify({
          output: { choices: [{ message: { content: [{ image: imageUrl }] } }] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    { preconnect: () => {} },
  );
}

describe('generateDashScopeImage egress, bounded download, and timeouts', () => {
  test('rejects private/metadata imageUrl returned by DashScope', async () => {
    stubDashScopeResponse('http://169.254.169.254/latest/meta-data/');
    await expect(
      generateDashScopeImage(DASHSCOPE_BINDING, { prompt: 'cat' }),
    ).rejects.toBeInstanceOf(EgressBlockedError);
  });

  test('rejects redirect hop from public image CDN to private IP', async () => {
    stubDashScopeResponse('https://cdn.example.com/out.png');
    await expect(
      generateDashScopeImage(
        DASHSCOPE_BINDING,
        { prompt: 'cat' },
        {
          lookup: async (host) =>
            host === 'cdn.example.com'
              ? [{ address: '93.184.216.34' }]
              : [{ address: '127.0.0.1' }],
          fetchImage: async () =>
            new Response(null, {
              status: 302,
              headers: { location: 'https://127.0.0.1/secret.png' },
            }),
        },
      ),
    ).rejects.toBeInstanceOf(EgressBlockedError);
  });

  test('aborts oversized DashScope image download before buffering full stream', async () => {
    stubDashScopeResponse('https://cdn.example.com/big.png');
    let pulled = 0;
    let cancelled = false;
    await expect(
      generateDashScopeImage(
        DASHSCOPE_BINDING,
        { prompt: 'cat' },
        {
          maxImageBytes: 128,
          lookup: async () => [{ address: '93.184.216.34' }],
          fetchImage: async () => {
            const stream = new ReadableStream<Uint8Array>({
              pull(controller) {
                pulled += 1;
                controller.enqueue(new Uint8Array(64));
              },
              cancel() {
                cancelled = true;
              },
            });
            return new Response(stream, {
              status: 200,
              headers: { 'content-type': 'image/png' },
            });
          },
        },
      ),
    ).rejects.toBeInstanceOf(ResponseTooLargeError);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(6);
  });
});

describe('media adapters timeout and AbortSignal wiring', () => {
  test('SdkImageAdapter aborts hung generation when timeoutMs fires', async () => {
    let seenSignal: AbortSignal | undefined;
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        seenSignal = init?.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    await expect(
      new SdkImageAdapter().generate(OPENAI_IMAGE_BINDING, { prompt: 'dog', timeoutMs: 30 }),
    ).rejects.toThrow();
    expect(seenSignal?.aborted).toBe(true);
  });

  test('SdkSpeechAdapter forwards timeout signal and aborts hung fetch', async () => {
    let seenSignal: AbortSignal | undefined;
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        seenSignal = init?.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    await expect(
      new SdkSpeechAdapter().synthesize(SPEECH_BINDING, { text: 'hello', timeoutMs: 30 }),
    ).rejects.toThrow();
    expect(seenSignal?.aborted).toBe(true);
  });

  test('SdkTranscriptionAdapter aborts hung transcription when timeoutMs fires', async () => {
    let seenSignal: AbortSignal | undefined;
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        seenSignal = init?.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    await expect(
      new SdkTranscriptionAdapter().transcribe(OPENAI_TRANSCRIPTION_BINDING, {
        audioBase64: Buffer.from('fake-audio').toString('base64'),
        timeoutMs: 30,
      }),
    ).rejects.toThrow();
    expect(seenSignal?.aborted).toBe(true);
  });
});
