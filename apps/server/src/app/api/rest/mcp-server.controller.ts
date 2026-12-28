import {
  Body,
  type BrixContext,
  Controller,
  Ctx,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Public,
  UseGuards,
} from '@harnesys/brix';
import { z } from 'zod';
import type { Principal } from '../../domain/identity/principal.ts';
import { McpElicitationBroker } from '../../infra/mcp-server/elicitation-broker.ts';
import { createHarnesysMcpAppsResourceProvider } from '../../infra/mcp-server/mcp-apps-resources.ts';
import {
  createMcpProtocolHandler,
  isRecord,
  jsonRpcFailure,
  McpErrorCodes,
  type McpProtocolHandler,
} from '../../infra/mcp-server/mcp-protocol.ts';
import {
  type McpTokenPrincipal,
  type McpTokenRecord,
  type McpTokenScopes,
  ScopedTokenStore,
} from '../../infra/mcp-server/scoped-token.ts';
import { McpToolHost } from '../../infra/mcp-server/tool-host.types.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { extractBearerToken } from '../guards/worker-desk-proxy.ts';

export const IssueMcpTokenBodySchema = z.object({
  agentId: z.string().trim().min(1).max(200),
  threadId: z.string().trim().min(1).max(200).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  expiresAt: z
    .string()
    .min(1)
    .refine((value) => !Number.isNaN(Date.parse(value)), 'expiresAt must be an ISO 8601 timestamp')
    .refine((value) => Date.parse(value) > Date.now(), 'expiresAt must be in the future')
    .optional(),
  scopes: z
    .object({
      allowTools: z.array(z.string().trim().min(1)).max(500).optional(),
      denyTools: z.array(z.string().trim().min(1)).max(500).optional(),
    })
    .optional(),
});
export type IssueMcpTokenBody = z.infer<typeof IssueMcpTokenBodySchema>;

export interface ListMcpTokensResponse {
  tokens: McpTokenRecord[];
}

export interface IssueMcpTokenResponse {
  token: string;
  record: McpTokenRecord;
}

export interface RevokeMcpTokenResponse {
  ok: boolean;
}

function jsonResponse(body: unknown, status: number, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(headers ?? {}),
    },
  });
}

function authFailure(message: string): Response {
  return jsonResponse(jsonRpcFailure(null, McpErrorCodes.unauthorized, message), 401, {
    'WWW-Authenticate': 'Bearer',
  });
}

const MCP_STREAM_KEEPALIVE_MS = 15_000;
const MCP_SESSION_HEADER = 'Mcp-Session-Id';

function mcpSessionIdOf(principal: McpTokenPrincipal): string {
  return `hms_${principal.tokenId}`;
}

/**
 * Streamable HTTP clients (including Claude Code) open a standalone GET event
 * stream right after initialize. Keep it open so the transport stays healthy;
 * the server is stateless and sends only keepalive comments on this channel.
 */
function mcpEventStream(
  request: Request,
  onWriter?: (write: (chunk: string) => void) => () => void,
): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let releaseWriter: (() => void) | undefined;
  let closed = false;
  let closeController: (() => void) | undefined;
  const cleanup = () => {
    if (closed) {
      return;
    }
    closed = true;
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    releaseWriter?.();
    releaseWriter = undefined;
    request.signal.removeEventListener('abort', onAbort);
    closeController?.();
  };
  const onAbort = () => cleanup();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      closeController = () => {
        try {
          controller.close();
        } catch {
          // stream already closed
        }
      };
      const write = (chunk: string) => {
        if (closed) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      releaseWriter = onWriter?.(write);
      request.signal.addEventListener('abort', onAbort, { once: true });
      write(': connected\n\n');
      timer = setInterval(() => write(': ping\n\n'), MCP_STREAM_KEEPALIVE_MS);
      timer.unref?.();
      if (request.signal.aborted) {
        cleanup();
      }
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

type VerifyRequestResult =
  | { ok: true; principal: McpTokenPrincipal }
  | { ok: false; response: Response };

@Public()
@Controller('mcp/:orgId')
export class McpServerController {
  private readonly protocol: McpProtocolHandler;
  private readonly elicitations = new McpElicitationBroker();

  constructor(
    private readonly tokens: ScopedTokenStore,
    host: McpToolHost,
  ) {
    this.protocol = createMcpProtocolHandler({
      host,
      resources: [createHarnesysMcpAppsResourceProvider()],
    });
  }

  private noteInitialize(principal: McpTokenPrincipal, payload: unknown): void {
    const messages = Array.isArray(payload) ? payload : [payload];
    for (const message of messages) {
      if (
        isRecord(message) &&
        message.method === 'initialize' &&
        Object.hasOwn(message, 'params')
      ) {
        this.elicitations.noteInitialize(principal.tokenId, message.params);
      }
    }
  }

  private async verifyRequest(orgId: string, request: Request): Promise<VerifyRequestResult> {
    const bearer = extractBearerToken(request.headers.get('authorization'));
    if (bearer === null) {
      return {
        ok: false,
        response: authFailure('Authorization: Bearer <token> is required'),
      };
    }
    let principal: McpTokenPrincipal | null;
    try {
      principal = await this.tokens.verify(orgId, bearer);
    } catch {
      principal = null;
    }
    if (principal === null) {
      return {
        ok: false,
        response: authFailure(
          'MCP bearer token is invalid, revoked, or scoped to another organization',
        ),
      };
    }
    return { ok: true, principal };
  }

  @Get()
  async stream(@Param('orgId') orgId: string, @Ctx() ctx: BrixContext): Promise<Response> {
    const request = ctx.req.raw;
    const verified = await this.verifyRequest(orgId, request);
    if (!verified.ok) {
      return verified.response;
    }
    return mcpEventStream(request, (write) =>
      this.elicitations.registerStream(verified.principal.tokenId, write),
    );
  }

  @Delete()
  @HttpCode(204)
  async closeSession(@Param('orgId') orgId: string, @Ctx() ctx: BrixContext): Promise<Response> {
    const request = ctx.req.raw;
    const verified = await this.verifyRequest(orgId, request);
    if (!verified.ok) {
      return verified.response;
    }
    this.elicitations.clear(verified.principal.tokenId);
    return new Response(null, { status: 204 });
  }

  @Post()
  async rpc(@Param('orgId') orgId: string, @Ctx() ctx: BrixContext): Promise<Response> {
    const request = ctx.req.raw;
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return jsonResponse(
        jsonRpcFailure(null, McpErrorCodes.invalidRequest, 'Content-Type must be application/json'),
        415,
      );
    }
    try {
      const verified = await this.verifyRequest(orgId, request);
      if (!verified.ok) {
        return verified.response;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(await request.text());
      } catch {
        return jsonResponse(jsonRpcFailure(null, McpErrorCodes.parseError, 'Parse error'), 400);
      }
      const tokenId = verified.principal.tokenId;
      let remaining: unknown = payload;
      if (Array.isArray(payload)) {
        remaining = payload.filter(
          (message) => !this.elicitations.handleClientMessage(tokenId, message),
        );
      } else if (this.elicitations.handleClientMessage(tokenId, payload)) {
        remaining = null;
      }
      const sessionHeaders = { [MCP_SESSION_HEADER]: mcpSessionIdOf(verified.principal) };
      if (remaining === null || (Array.isArray(remaining) && remaining.length === 0)) {
        return new Response(null, { status: 202, headers: sessionHeaders });
      }
      this.noteInitialize(verified.principal, remaining);
      const response = await this.protocol.handle(verified.principal, remaining, {
        signal: request.signal,
        elicit: (elicitation) =>
          this.elicitations.elicit(verified.principal.tokenId, elicitation, request.signal),
      });
      if (response === null) {
        return new Response(null, { status: 202, headers: sessionHeaders });
      }
      return jsonResponse(response, 200, sessionHeaders);
    } catch (error) {
      return jsonResponse(
        jsonRpcFailure(
          null,
          McpErrorCodes.internalError,
          error instanceof Error ? error.message : 'Internal error',
        ),
        500,
      );
    }
  }
}

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/mcp-tokens')
export class McpTokenAdminController {
  constructor(private readonly tokens: ScopedTokenStore) {}

  @Get()
  async list(@Param('orgId') orgId: string): Promise<ListMcpTokensResponse> {
    return { tokens: await this.tokens.list(orgId) };
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  async issue(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(IssueMcpTokenBodySchema) body: IssueMcpTokenBody,
  ): Promise<IssueMcpTokenResponse> {
    if (principal.kind !== 'user') {
      throw new Error('MCP token issuance requires a user principal');
    }
    const scopes: McpTokenScopes | undefined =
      body.scopes === undefined
        ? undefined
        : {
            ...(body.scopes.allowTools === undefined ? {} : { allowTools: body.scopes.allowTools }),
            ...(body.scopes.denyTools === undefined ? {} : { denyTools: body.scopes.denyTools }),
          };
    const issued = await this.tokens.issue({
      orgId,
      agentId: body.agentId,
      ...(body.threadId === undefined ? {} : { threadId: body.threadId }),
      ...(body.label === undefined ? {} : { label: body.label }),
      ...(body.expiresAt === undefined ? {} : { expiresAt: body.expiresAt }),
      ...(scopes === undefined ? {} : { scopes }),
    });
    return { token: issued.token, record: issued.record };
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':tokenId')
  @HttpCode(200)
  async revoke(
    @Param('orgId') orgId: string,
    @Param('tokenId') tokenId: string,
  ): Promise<RevokeMcpTokenResponse> {
    return { ok: await this.tokens.revoke(orgId, tokenId) };
  }
}
