import { describe, expect, test } from 'bun:test';
import { defineAddon } from './define-addon.ts';
import { startAddonProcess } from './process-entry.ts';
import { encodeMessage, MAX_MESSAGE_BYTES, request } from './protocol/envelope.ts';

function chunkBytes(bytes: Uint8Array, size: number): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += size) {
    chunks.push(bytes.subarray(offset, offset + size));
  }
  return chunks;
}

async function runProcessWithChunks(
  chunks: Uint8Array[],
  expectedResponses: number,
  echoHandler?: (input: Record<string, unknown>) => unknown,
): Promise<{ stdout: string[]; stderr: string[] }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let resolveDone = (): void => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const definition = defineAddon({
    tools: {
      'demo.echo': async (input) => {
        return echoHandler ? echoHandler(input) : { echoed: input };
      },
    },
  });

  async function* stdin(): AsyncIterable<Uint8Array> {
    for (const chunk of chunks) {
      yield chunk;
    }
  }

  const processPromise = startAddonProcess({
    definition,
    addon: { id: 'harnesys.test', version: '1.0.0' },
    wiring: {
      stdin: stdin(),
      stdout: {
        write(line: string) {
          stdout.push(line);
          if (stdout.length >= expectedResponses) {
            resolveDone();
          }
        },
      },
      stderr: {
        write(line: string) {
          stderr.push(line);
        },
      },
    },
  });

  await processPromise;
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 200))]);
  return { stdout, stderr };
}

function toolCallParams(payload: Record<string, unknown>) {
  return {
    pack: 'demo',
    tool: 'demo.echo',
    input: payload,
    _meta: {
      correlationId: 'corr-1',
      deadline: Date.now() + 30_000,
      principal: { type: 'system' as const },
      locale: 'en',
    },
  };
}

describe('startAddonProcess NDJSON framing', () => {
  test('reassembles large JSON-RPC frames split across many small chunks', async () => {
    const bigText = 'x'.repeat(20_000);
    const frame = encodeMessage(request('tools.call', 1, toolCallParams({ text: bigText })));
    const bytes = new TextEncoder().encode(frame);
    const chunks = chunkBytes(bytes, 137);

    const { stdout, stderr } = await runProcessWithChunks(chunks, 1);

    expect(stderr).toEqual([]);
    expect(stdout).toHaveLength(1);
    const parsed = JSON.parse(stdout[0] ?? '') as {
      id: number;
      result?: { output: { echoed: { text: string } } };
    };
    expect(parsed.id).toBe(1);
    expect(parsed.result?.output.echoed.text).toBe(bigText);
  });

  test('preserves multi-byte UTF-8 characters split mid-sequence across chunks', async () => {
    const text = '🚀 Привет мир 日本語 🌍';
    const frame = encodeMessage(request('tools.call', 2, toolCallParams({ text })));
    const bytes = new TextEncoder().encode(frame);
    // Split 1 byte per chunk so every multi-byte UTF-8 sequence is split across chunks.
    const chunks = chunkBytes(bytes, 1);

    const { stdout, stderr } = await runProcessWithChunks(chunks, 1);

    expect(stderr).toEqual([]);
    expect(stdout).toHaveLength(1);
    const parsed = JSON.parse(stdout[0] ?? '') as {
      id: number;
      result?: { output: { echoed: { text: string } } };
    };
    expect(parsed.id).toBe(2);
    expect(parsed.result?.output.echoed.text).toBe(text);
  });

  test('flushes a trailing frame without a terminating newline on EOF', async () => {
    const frame = encodeMessage(request('tools.call', 3, toolCallParams({ ok: true }))).trimEnd();
    const bytes = new TextEncoder().encode(frame);

    const { stdout, stderr } = await runProcessWithChunks([bytes], 1);

    expect(stderr).toEqual([]);
    expect(stdout).toHaveLength(1);
    const parsed = JSON.parse(stdout[0] ?? '') as {
      id: number;
      result?: { output: { echoed: { ok: boolean } } };
    };
    expect(parsed.id).toBe(3);
    expect(parsed.result?.output.echoed.ok).toBe(true);
  });

  test('rejects incoming frames exceeding MAX_MESSAGE_BYTES and recovers for next line', async () => {
    const encoder = new TextEncoder();
    const oversizeChunk = encoder.encode('a'.repeat(MAX_MESSAGE_BYTES + 128));
    const newline = encoder.encode('\n');
    const validFrame = encoder.encode(
      encodeMessage(request('tools.call', 4, toolCallParams({ recovered: true }))),
    );

    const { stdout } = await runProcessWithChunks([oversizeChunk, newline, validFrame], 2);

    expect(stdout).toHaveLength(2);
    const errorReply = JSON.parse(stdout[0] ?? '') as {
      id: number | null;
      error?: { data?: { reason: string; detail?: string } };
    };
    expect(errorReply.id).toBeNull();
    expect(errorReply.error?.data?.reason).toBe('invalid_params');

    const okReply = JSON.parse(stdout[1] ?? '') as {
      id: number;
      result?: { output: { echoed: { recovered: boolean } } };
    };
    expect(okReply.id).toBe(4);
    expect(okReply.result?.output.echoed.recovered).toBe(true);
  });
});
