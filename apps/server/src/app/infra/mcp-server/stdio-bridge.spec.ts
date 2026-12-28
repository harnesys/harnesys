import { describe, expect, test } from 'bun:test';
import { type McpFetchLike, parseMcpStdioBridgeArgs, runMcpStdioBridge } from './stdio-bridge.ts';

async function* chunks(...values: string[]): AsyncIterable<string> {
  for (const value of values) {
    yield value;
  }
}

function collector(): { writes: string[]; output: { write(chunk: string): void } } {
  const writes: string[] = [];
  return {
    writes,
    output: {
      write(chunk: string) {
        writes.push(chunk);
      },
    },
  };
}

interface RecordedCall {
  url: string;
  body: string;
  authorization: string | null;
  contentType: string | null;
}

describe('runMcpStdioBridge', () => {
  test('forwards ndjson lines with bearer auth and writes responses', async () => {
    const calls: RecordedCall[] = [];
    const fetchImpl: McpFetchLike = async (input, init) => {
      const headers = new Headers(init?.headers);
      const body = String(init?.body ?? '');
      calls.push({
        url: input,
        body,
        authorization: headers.get('authorization'),
        contentType: headers.get('content-type'),
      });
      if (body.includes('notifications/initialized')) {
        return new Response(null, { status: 202 });
      }
      return Response.json({ jsonrpc: '2.0', id: 1, result: { ok: true } });
    };
    const { writes, output } = collector();
    await runMcpStdioBridge({
      url: 'http://localhost:4100/api/mcp/org-1',
      token: 'hmt_test',
      fetchImpl,
      input: chunks(
        '{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0",',
        '"method":"notifications/initialized"}\n',
      ),
      output,
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({
      url: 'http://localhost:4100/api/mcp/org-1',
      body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
      authorization: 'Bearer hmt_test',
      contentType: 'application/json',
    });
    expect(calls[1]?.body).toBe('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    expect(writes).toEqual(['{"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n']);
  });

  test('forwards batches and reports transport errors as JSON-RPC errors', async () => {
    const fetchImpl: McpFetchLike = async (_input, init) => {
      const body = String(init?.body ?? '');
      if (body.startsWith('[')) {
        return Response.json([
          { jsonrpc: '2.0', id: 1, result: {} },
          { jsonrpc: '2.0', id: 2, result: {} },
        ]);
      }
      throw new Error('connection refused');
    };
    const { writes, output } = collector();
    await runMcpStdioBridge({
      url: 'http://localhost:4100/api/mcp/org-1',
      token: 'hmt_test',
      fetchImpl,
      input: chunks(
        '[{"jsonrpc":"2.0","id":1,"method":"ping"},{"jsonrpc":"2.0","id":2,"method":"ping"}]\n',
        '{"jsonrpc":"2.0","id":3,"method":"ping"}\n',
      ),
      output,
    });
    expect(writes).toHaveLength(2);
    const batch = JSON.parse(writes[0] ?? '[]') as Array<{ id: number }>;
    expect(batch.map((entry) => entry.id)).toEqual([1, 2]);
    const errorLine = JSON.parse(writes[1] ?? '{}') as {
      error: { code: number; message: string };
    };
    expect(errorLine.error.code).toBe(-32603);
    expect(errorLine.error.message).toContain('connection refused');
  });

  test('parses CLI args and environment fallbacks', () => {
    expect(parseMcpStdioBridgeArgs(['--url', 'http://x/mcp/a', '--token', 'hmt_x'], {})).toEqual({
      url: 'http://x/mcp/a',
      token: 'hmt_x',
    });
    expect(
      parseMcpStdioBridgeArgs(['--url=http://y/mcp/b'], { HARNESYS_MCP_TOKEN: 'hmt_env' }),
    ).toEqual({
      url: 'http://y/mcp/b',
      token: 'hmt_env',
    });
    expect(
      parseMcpStdioBridgeArgs([], {
        HARNESYS_MCP_URL: 'http://z/mcp/c',
        HARNESYS_MCP_TOKEN: 'hmt_env2',
      }),
    ).toEqual({
      url: 'http://z/mcp/c',
      token: 'hmt_env2',
    });
    expect(parseMcpStdioBridgeArgs([], {})).toBeNull();
  });
});
