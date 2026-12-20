export interface StubToolCall {
  id?: string;
  name: string;
  arguments?: unknown;
}

export type StubModelReply =
  | string
  | {
      content?: string;
      toolCalls?: StubToolCall[];
    };

export interface StubModelRequest {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

export interface StubModelServerOptions {
  model?: string;
  reply?: StubModelReply;
  port?: number;
}

export interface StubModelServer {
  readonly url: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly requests: StubModelRequest[];
  setReply(reply: StubModelReply): void;
  enqueueReply(reply: StubModelReply): void;
  reset(): void;
  close(): Promise<void>;
}

function normalizeReply(reply: StubModelReply): {
  content: string;
  toolCalls: StubToolCall[];
} {
  if (typeof reply === 'string') {
    return { content: reply, toolCalls: [] };
  }
  return {
    content: reply.content ?? '',
    toolCalls: reply.toolCalls ?? [],
  };
}

function chunkJson(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function completionChunks(input: {
  id: string;
  model: string;
  content: string;
  toolCalls: StubToolCall[];
}): string {
  const chunks: string[] = [];
  const firstDelta: Record<string, unknown> = { role: 'assistant' };
  if (input.content.length > 0 || input.toolCalls.length === 0) {
    firstDelta.content = '';
  }
  chunks.push(
    chunkJson({
      id: input.id,
      object: 'chat.completion.chunk',
      created: 0,
      model: input.model,
      choices: [{ index: 0, delta: firstDelta, finish_reason: null }],
    }),
  );
  if (input.content.length > 0) {
    chunks.push(
      chunkJson({
        id: input.id,
        object: 'chat.completion.chunk',
        created: 0,
        model: input.model,
        choices: [{ index: 0, delta: { content: input.content }, finish_reason: null }],
      }),
    );
  }
  input.toolCalls.forEach((toolCall, index) => {
    chunks.push(
      chunkJson({
        id: input.id,
        object: 'chat.completion.chunk',
        created: 0,
        model: input.model,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index,
                  id: toolCall.id ?? `stub-call-${index + 1}`,
                  type: 'function',
                  function: {
                    name: toolCall.name,
                    arguments: JSON.stringify(toolCall.arguments ?? {}),
                  },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      }),
    );
  });
  chunks.push(
    chunkJson({
      id: input.id,
      object: 'chat.completion.chunk',
      created: 0,
      model: input.model,
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: input.toolCalls.length > 0 ? 'tool_calls' : 'stop',
        },
      ],
    }),
  );
  chunks.push(
    chunkJson({
      id: input.id,
      object: 'chat.completion.chunk',
      created: 0,
      model: input.model,
      choices: [],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
  chunks.push('data: [DONE]\n\n');
  return chunks.join('');
}

export function startStubModelServer(options: StubModelServerOptions = {}): StubModelServer {
  const model = options.model ?? 'stub-model';
  const requests: StubModelRequest[] = [];
  const queue: StubModelReply[] = [];
  let fallback: StubModelReply = options.reply ?? 'stub-response';
  let completionSeq = 0;

  const nextReply = (): StubModelReply => queue.shift() ?? fallback;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port ?? 0,
    async fetch(request) {
      const url = new URL(request.url);
      const method = request.method.toUpperCase();
      let body: Record<string, unknown> | null = null;
      if (method === 'POST' || method === 'PATCH') {
        const text = await request.text();
        if (text.length > 0) {
          try {
            const parsed: unknown = JSON.parse(text);
            body =
              typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)
                : { input: parsed };
          } catch {
            body = null;
          }
        }
      }
      requests.push({ method, path: url.pathname, body });

      if (method === 'GET' && (url.pathname === '/v1/models' || url.pathname === '/models')) {
        return Response.json({
          object: 'list',
          data: [{ id: model, object: 'model', created: 0, owned_by: 'stub' }],
        });
      }

      if (
        method === 'POST' &&
        (url.pathname === '/v1/chat/completions' || url.pathname === '/chat/completions')
      ) {
        const reply = normalizeReply(nextReply());
        const requestModel = typeof body?.model === 'string' ? body.model : model;
        const stream = body?.stream === true;
        completionSeq += 1;
        const id = `chatcmpl-stub-${completionSeq}`;
        if (stream) {
          const text = completionChunks({
            id,
            model: requestModel,
            content: reply.content,
            toolCalls: reply.toolCalls,
          });
          return new Response(text, {
            headers: {
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-cache',
              connection: 'keep-alive',
            },
          });
        }
        const message: Record<string, unknown> = {
          role: 'assistant',
          content: reply.content.length > 0 ? reply.content : null,
        };
        if (reply.toolCalls.length > 0) {
          message.tool_calls = reply.toolCalls.map((toolCall, index) => ({
            id: toolCall.id ?? `stub-call-${index + 1}`,
            type: 'function',
            function: {
              name: toolCall.name,
              arguments: JSON.stringify(toolCall.arguments ?? {}),
            },
          }));
        }
        return Response.json({
          id,
          object: 'chat.completion',
          created: 0,
          model: requestModel,
          choices: [
            {
              index: 0,
              message,
              finish_reason: reply.toolCalls.length > 0 ? 'tool_calls' : 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        });
      }

      if (
        method === 'POST' &&
        (url.pathname === '/v1/embeddings' || url.pathname === '/embeddings')
      ) {
        const rawInput = body?.input;
        const inputs = Array.isArray(rawInput) ? rawInput : [rawInput];
        return Response.json({
          object: 'list',
          model: typeof body?.model === 'string' ? body.model : model,
          data: inputs.map((_, index) => ({
            object: 'embedding',
            index,
            embedding: [0.01, 0.02, 0.03, 0.04],
          })),
          usage: { prompt_tokens: 1, total_tokens: 1 },
        });
      }

      return Response.json({ error: { message: `unhandled stub route ${method} ${url.pathname}` } }, { status: 404 });
    },
  });

  const url = `http://127.0.0.1:${server.port}`;
  return {
    url,
    baseUrl: `${url}/v1`,
    model,
    requests,
    setReply(reply) {
      fallback = reply;
    },
    enqueueReply(reply) {
      queue.push(reply);
    },
    reset() {
      requests.length = 0;
      queue.length = 0;
      completionSeq = 0;
    },
    async close() {
      await server.stop(true);
    },
  };
}
