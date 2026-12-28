// biome-ignore-all lint/style/noRestrictedImports: A2A protocol controller delegates to self-contained infra/a2a adapter
// biome-ignore-all lint/style/noExcessiveLinesPerFile: protocol controller keeps auth, JSON-RPC and SSE wiring together
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: JSON-RPC endpoint handles auth, parse, capability and stream dispatch together
import { type BrixContext, Controller, Ctx, Get, Param, Post, Public } from '@harnesys/brix';
import { A2AExecutor } from '../../infra/a2a/executor.ts';
import { A2ATokenVerifier, assertA2ACapability } from '../../infra/a2a/token-verifier.ts';
import {
  A2A_ERROR_CODES,
  A2AAuthError,
  A2AProtocolError,
  type A2AStreamResponse,
  type JsonRpcId,
  jsonRpcErrorResponse,
  jsonRpcIdOf,
  jsonRpcSuccessResponse,
  requiredCapabilityForMethod,
} from '../../infra/a2a/types.ts';

function rpcUrlOf(request: Request): string {
  const url = new URL(request.url);
  const suffix = '/.well-known/agent-card.json';
  const pathname = url.pathname.endsWith(suffix)
    ? url.pathname.slice(0, -suffix.length)
    : url.pathname.replace(/\/+$/, '');
  return `${url.origin}${pathname}`;
}

function sseFrame(id: JsonRpcId, result: unknown): string {
  return `data: ${JSON.stringify(jsonRpcSuccessResponse(id, result))}\n\n`;
}

function enqueueSse(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  chunk: string,
): boolean {
  try {
    controller.enqueue(encoder.encode(chunk));
    return true;
  } catch {
    return false;
  }
}

function sseErrorFrame(id: JsonRpcId, error: unknown): string {
  if (error instanceof A2AProtocolError) {
    return `data: ${JSON.stringify(
      jsonRpcErrorResponse({
        id,
        code: error.code,
        message: error.message,
        reason: error.reason,
        ...(error.metadata === undefined ? {} : { metadata: error.metadata }),
      }),
    )}\n\n`;
  }
  if (error instanceof A2AAuthError) {
    return `data: ${JSON.stringify(
      jsonRpcErrorResponse({
        id,
        code: -32000,
        message: error.message,
        reason: error.code,
      }),
    )}\n\n`;
  }
  return `data: ${JSON.stringify(
    jsonRpcErrorResponse({
      id,
      code: A2A_ERROR_CODES.internalError,
      message: error instanceof Error ? error.message : 'Internal error',
      reason: 'INTERNAL_ERROR',
    }),
  )}\n\n`;
}

async function pumpJsonRpcSse(input: {
  controller: ReadableStreamDefaultController<Uint8Array>;
  encoder: TextEncoder;
  id: JsonRpcId;
  iterator: AsyncIterator<A2AStreamResponse>;
  isClosed: () => boolean;
  close: () => void;
}): Promise<void> {
  try {
    while (!input.isClosed()) {
      const next = await input.iterator.next();
      if (next.done === true || input.isClosed()) {
        break;
      }
      if (!enqueueSse(input.controller, input.encoder, sseFrame(input.id, next.value))) {
        break;
      }
    }
  } catch (error) {
    if (!input.isClosed()) {
      enqueueSse(input.controller, input.encoder, sseErrorFrame(input.id, error));
    }
  } finally {
    try {
      await input.iterator.return?.();
    } catch {
      // stream iterator already closed
    }
    input.close();
  }
}

function streamJsonRpcSse(
  id: JsonRpcId,
  events: AsyncIterable<A2AStreamResponse>,
  control: { abort: () => void; dispose?: () => void },
): Response {
  const encoder = new TextEncoder();
  let closed = false;
  let iterator: AsyncIterator<A2AStreamResponse> | undefined;
  let abortStream: (() => void) | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      iterator = events[Symbol.asyncIterator]();
      const close = () => {
        if (closed) {
          return;
        }
        closed = true;
        control.dispose?.();
        try {
          controller.close();
        } catch {
          // stream already closed
        }
      };
      abortStream = () => {
        if (closed) {
          return;
        }
        closed = true;
        control.dispose?.();
        control.abort();
        try {
          void Promise.resolve(iterator?.return?.()).catch(() => {});
        } catch {
          // iterator already closed
        }
      };
      void pumpJsonRpcSse({
        controller,
        encoder,
        id,
        iterator,
        isClosed: () => closed,
        close,
      });
    },
    cancel() {
      abortStream?.();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

function authErrorResponse(error: A2AAuthError, id: JsonRpcId): Response {
  return Response.json(
    jsonRpcErrorResponse({
      id,
      code: -32000,
      message: error.message,
      reason: error.code,
    }),
    { status: error.status },
  );
}

@Public()
@Controller('a2a/:orgId/agents/:agentId')
export class A2AController {
  constructor(
    private readonly verifier: A2ATokenVerifier,
    private readonly executor: A2AExecutor,
  ) {}

  @Get('.well-known/agent-card.json')
  async agentCard(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    try {
      await this.verifier.verify({
        authorization: ctx.req.raw.headers.get('Authorization'),
        orgId,
        agentId,
      });
      const card = await this.executor.getAgentCard(orgId, agentId, rpcUrlOf(ctx.req.raw));
      return Response.json(card, { status: 200 });
    } catch (error) {
      if (error instanceof A2AAuthError) {
        return Response.json(
          { error: { code: error.code, message: error.message } },
          { status: error.status },
        );
      }
      if (error instanceof A2AProtocolError) {
        const status = error.httpStatus === 200 ? 500 : error.httpStatus;
        return Response.json({ error: { code: error.reason, message: error.message } }, { status });
      }
      return Response.json(
        { error: { code: 'INTERNAL_ERROR', message: 'Internal error' } },
        { status: 500 },
      );
    }
  }

  @Post()
  async rpc(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    let id: JsonRpcId = null;
    const abortController = new AbortController();
    const requestSignal = ctx.req.raw.signal;
    const onRequestAbort = () => abortController.abort();
    if (requestSignal?.aborted === true) {
      abortController.abort();
    } else {
      requestSignal?.addEventListener('abort', onRequestAbort, { once: true });
    }
    let streamOwnsAbortListener = false;
    try {
      const auth = await this.verifier.verify({
        authorization: ctx.req.raw.headers.get('Authorization'),
        orgId,
        agentId,
      });
      let payload: unknown;
      try {
        payload = JSON.parse(await ctx.req.raw.text());
      } catch {
        return Response.json(
          jsonRpcErrorResponse({
            id: null,
            code: A2A_ERROR_CODES.parseError,
            message: 'Parse error',
            reason: 'PARSE_ERROR',
          }),
          { status: 400 },
        );
      }
      id = jsonRpcIdOf(payload);
      if (
        typeof payload === 'object' &&
        payload !== null &&
        typeof (payload as { method?: unknown }).method === 'string'
      ) {
        const capability = requiredCapabilityForMethod((payload as { method: string }).method);
        if (capability !== null) {
          assertA2ACapability(auth, capability);
        }
      }
      const outcome = await this.executor.handleRpc(auth, payload, {
        signal: abortController.signal,
        rpcUrl: rpcUrlOf(ctx.req.raw),
      });
      if (outcome.kind === 'stream') {
        streamOwnsAbortListener = true;
        return streamJsonRpcSse(outcome.id, outcome.events, {
          abort: () => abortController.abort(),
          dispose: () => requestSignal?.removeEventListener('abort', onRequestAbort),
        });
      }
      return Response.json(outcome.response, { status: outcome.httpStatus });
    } catch (error) {
      if (error instanceof A2AAuthError) {
        return authErrorResponse(error, id);
      }
      if (error instanceof A2AProtocolError) {
        return Response.json(
          jsonRpcErrorResponse({
            id,
            code: error.code,
            message: error.message,
            reason: error.reason,
            ...(error.metadata === undefined ? {} : { metadata: error.metadata }),
          }),
          { status: error.httpStatus },
        );
      }
      return Response.json(
        jsonRpcErrorResponse({
          id,
          code: A2A_ERROR_CODES.internalError,
          message: 'Internal error',
          reason: 'INTERNAL_ERROR',
        }),
        { status: 200 },
      );
    } finally {
      if (!streamOwnsAbortListener) {
        requestSignal?.removeEventListener('abort', onRequestAbort);
      }
    }
  }
}
