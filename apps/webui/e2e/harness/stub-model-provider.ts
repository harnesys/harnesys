import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

export interface E2eStubToolCall {
  id?: string;
  name: string;
  arguments?: unknown;
}

export type E2eStubModelReply =
  | string
  | {
      content?: string;
      toolCalls?: E2eStubToolCall[];
    };

export interface E2eStubModelRequest {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

export interface E2eStubModelServerOptions {
  model?: string;
  reply?: E2eStubModelReply;
}

export interface E2eStubModelServer {
  readonly url: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly requests: E2eStubModelRequest[];
  setReply(reply: E2eStubModelReply): void;
  enqueueReply(reply: E2eStubModelReply): void;
  reset(): void;
  close(): Promise<void>;
}

function normalizeReply(reply: E2eStubModelReply): {
  content: string;
  toolCalls: E2eStubToolCall[];
} {
  if (typeof reply === 'string') {
    return { content: reply, toolCalls: [] };
  }
  return {
    content: reply.content ?? '',
    toolCalls: reply.toolCalls ?? [],
  };
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  const text = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}

function completionSse(input: {
  id: string;
  model: string;
  content: string;
  toolCalls: E2eStubToolCall[];
}): string {
  const chunk = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;
  const chunks: string[] = [];
  const firstDelta: Record<string, unknown> = { role: 'assistant' };
  if (input.content.length > 0 || input.toolCalls.length === 0) {
    firstDelta.content = '';
  }
  chunks.push(
    chunk({
      id: input.id,
      object: 'chat.completion.chunk',
      created: 0,
      model: input.model,
      choices: [{ index: 0, delta: firstDelta, finish_reason: null }],
    }),
  );
  if (input.content.length > 0) {
    chunks.push(
      chunk({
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
      chunk({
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
    chunk({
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
    chunk({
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

export async function startE2eStubModelServer(
  options: E2eStubModelServerOptions = {},
): Promise<E2eStubModelServer> {
  const model = options.model ?? 'stub-model';
  const requests: E2eStubModelRequest[] = [];
  const queue: E2eStubModelReply[] = [];
  let fallback: E2eStubModelReply = options.reply ?? 'stub-response';
  let completionSeq = 0;
  const nextReply = (): E2eStubModelReply => queue.shift() ?? fallback;

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = (req.method ?? 'GET').toUpperCase();
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    let body: Record<string, unknown> | null = null;
    if (method === 'POST' || method === 'PATCH') {
      const text = await readBody(req);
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
    requests.push({ method, path, body });

    if (method === 'GET' && (path === '/v1/models' || path === '/models')) {
      json(res, 200, {
        object: 'list',
        data: [{ id: model, object: 'model', created: 0, owned_by: 'stub' }],
      });
      return;
    }
    if (
      method === 'POST' &&
      (path === '/v1/chat/completions' || path === '/chat/completions')
    ) {
      const reply = normalizeReply(nextReply());
      const requestModel = typeof body?.model === 'string' ? body.model : model;
      completionSeq += 1;
      const id = `chatcmpl-stub-${completionSeq}`;
      if (body?.stream === true) {
        const text = completionSse({
          id,
          model: requestModel,
          content: reply.content,
          toolCalls: reply.toolCalls,
        });
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        res.end(text);
        return;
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
      json(res, 200, {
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
      return;
    }
    if (method === 'POST' && (path === '/v1/embeddings' || path === '/embeddings')) {
      const rawInput = body?.input;
      const inputs = Array.isArray(rawInput) ? rawInput : [rawInput];
      json(res, 200, {
        object: 'list',
        model: typeof body?.model === 'string' ? body.model : model,
        data: inputs.map((_, index) => ({
          object: 'embedding',
          index,
          embedding: [0.01, 0.02, 0.03, 0.04],
        })),
        usage: { prompt_tokens: 1, total_tokens: 1 },
      });
      return;
    }
    json(res, 404, { error: { message: `unhandled stub route ${method} ${path}` } });
  };

  const server: Server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      json(res, 500, { error: { message: error instanceof Error ? error.message : String(error) } });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('stub model server did not bind a TCP port');
  }
  const url = `http://127.0.0.1:${address.port}`;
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
    close() {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
