import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  OrgLspListResponse,
  PutOrgLspRuntimeBody,
  UpsertOrgLspServerBody,
} from '@harnesys/contracts';
import { PutOrgLspRuntimeBodySchema, UpsertOrgLspServerBodySchema } from '@harnesys/contracts';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';
import { DeleteOrgLspServerUseCase } from '../../application/lsp/delete-org-lsp-server.use-case.ts';
import { GetOrgLspUseCase } from '../../application/lsp/get-org-lsp.use-case.ts';
import { GetSourceLspUseCase } from '../../application/lsp/get-source-lsp.use-case.ts';
import { InstallOrgLspBinaryUseCase } from '../../application/lsp/install-org-lsp-binary.use-case.ts';
import { LspQueryUseCase } from '../../application/lsp/lsp-query.use-case.ts';
import {
  type LspCompletionQueryBody,
  LspCompletionQuerySchema,
  type LspCompletionResolveQueryBody,
  LspCompletionResolveQuerySchema,
  LspCompletionResolveUseCase,
  LspCompletionUseCase,
  LspDefinitionUseCase,
  LspDiagnosticsUseCase,
  type LspDocumentSyncBody,
  LspDocumentSyncSchema,
  LspDocumentSyncUseCase,
  LspEventsQuerySchema,
  LspHoverUseCase,
  type LspQueryBody,
  LspQuerySchema,
  LspReferencesUseCase,
} from '../../application/lsp/lsp-query.use-cases.ts';
import { PutOrgLspUseCase } from '../../application/lsp/put-org-lsp.use-case.ts';
import { PutOrgLspRuntimeUseCase } from '../../application/lsp/put-org-lsp-runtime.use-case.ts';
import { PutSourceLspUseCase } from '../../application/lsp/put-source-lsp.use-case.ts';
import { RestartOrgLspServerUseCase } from '../../application/lsp/restart-org-lsp-server.use-case.ts';
import { SetOrgLspServerStateUseCase } from '../../application/lsp/set-org-lsp-server-state.use-case.ts';
import { UpsertOrgLspServerUseCase } from '../../application/lsp/upsert-org-lsp-server.use-case.ts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller()
export class LspController {
  constructor(
    private readonly getOrgLsp: GetOrgLspUseCase,
    private readonly putOrgLsp: PutOrgLspUseCase,
    private readonly putOrgLspRuntime: PutOrgLspRuntimeUseCase,
    private readonly upsertServer: UpsertOrgLspServerUseCase,
    private readonly deleteServer: DeleteOrgLspServerUseCase,
    private readonly installBinary: InstallOrgLspBinaryUseCase,
    private readonly restartServer: RestartOrgLspServerUseCase,
    private readonly setServerState: SetOrgLspServerStateUseCase,
    private readonly getSourceLsp: GetSourceLspUseCase,
    private readonly putSourceLsp: PutSourceLspUseCase,
    private readonly lspDocuments: LspDocumentSyncUseCase,
    private readonly lspDiagnostics: LspDiagnosticsUseCase,
    private readonly lspHover: LspHoverUseCase,
    private readonly lspDefinition: LspDefinitionUseCase,
    private readonly lspReferences: LspReferencesUseCase,
    private readonly lspCompletion: LspCompletionUseCase,
    private readonly lspCompletionResolve: LspCompletionResolveUseCase,
    private readonly lspQuery: LspQueryUseCase,
    private readonly lsp: LspPort,
  ) {}

  @Get('orgs/:orgId/lsp')
  async orgList(@Param('orgId') orgId: string): Promise<OrgLspListResponse> {
    return await this.getOrgLsp.execute({ orgId });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('orgs/:orgId/lsp')
  async orgPut(@Param('orgId') orgId: string, @Body() body: unknown): Promise<OrgLspListResponse> {
    return await this.putOrgLsp.execute({ orgId, body });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('orgs/:orgId/lsp/runtime')
  orgRuntimePut(
    @Param('orgId') orgId: string,
    @Body(PutOrgLspRuntimeBodySchema) body: PutOrgLspRuntimeBody,
  ): Promise<OrgLspListResponse> {
    return this.putOrgLspRuntime.execute({ orgId, body });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('orgs/:orgId/lsp/servers/:serverId')
  orgServerUpsert(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
    @Body(UpsertOrgLspServerBodySchema) body: UpsertOrgLspServerBody,
  ): Promise<OrgLspListResponse> {
    return this.upsertServer.execute({ orgId, serverId, body });
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('orgs/:orgId/lsp/servers/:serverId')
  @HttpCode(204)
  orgServerRemove(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
  ): Promise<void> {
    return this.deleteServer.execute({ orgId, serverId });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/lsp/servers/:serverId/install-binary')
  orgInstallBinary(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
  ): Promise<OrgLspListResponse> {
    return this.installBinary.execute({ orgId, serverId });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/lsp/:serverId/restart')
  async orgRestart(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
  ): Promise<OrgLspListResponse> {
    return await this.restartServer.execute({ orgId, serverId });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/lsp/:serverId/stop')
  async orgStop(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
  ): Promise<OrgLspListResponse> {
    return await this.setServerState.execute({ orgId, serverId, disabled: true });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/lsp/:serverId/enable')
  async orgEnable(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
  ): Promise<OrgLspListResponse> {
    return await this.setServerState.execute({ orgId, serverId, disabled: false });
  }

  @Get('orgs/:orgId/sources/:sourceId/lsp')
  async sourceList(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
  ): Promise<OrgLspListResponse> {
    return await this.getSourceLsp.execute({ orgId, sourceId });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('orgs/:orgId/sources/:sourceId/lsp')
  async sourcePut(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body() body: unknown,
  ): Promise<OrgLspListResponse> {
    return await this.putSourceLsp.execute({ orgId, sourceId, body });
  }

  @Post('orgs/:orgId/lsp/documents')
  @HttpCode(202)
  syncDocument(
    @Param('orgId') orgId: string,
    @Body(LspDocumentSyncSchema) body: LspDocumentSyncBody,
  ) {
    return this.lspDocuments.execute({ ...body, orgId });
  }

  @Post('orgs/:orgId/lsp/diagnostics')
  diagnostics(
    @Param('orgId') orgId: string,
    @Body(LspQuerySchema) body: LspQueryBody,
  ): Promise<unknown> {
    return this.lspDiagnostics.execute({ ...body, orgId });
  }

  @Post('orgs/:orgId/lsp/hover')
  hover(@Param('orgId') orgId: string, @Body(LspQuerySchema) body: LspQueryBody): Promise<unknown> {
    return this.lspHover.execute({ ...body, orgId });
  }

  @Post('orgs/:orgId/lsp/definition')
  definition(
    @Param('orgId') orgId: string,
    @Body(LspQuerySchema) body: LspQueryBody,
  ): Promise<unknown> {
    return this.lspDefinition.execute({ ...body, orgId });
  }

  @Post('orgs/:orgId/lsp/references')
  references(
    @Param('orgId') orgId: string,
    @Body(LspQuerySchema) body: LspQueryBody,
  ): Promise<unknown> {
    return this.lspReferences.execute({ ...body, orgId });
  }

  @Post('orgs/:orgId/lsp/completion')
  completion(
    @Param('orgId') orgId: string,
    @Body(LspCompletionQuerySchema) body: LspCompletionQueryBody,
  ): Promise<unknown> {
    return this.lspCompletion.execute({ ...body, orgId });
  }

  @Post('orgs/:orgId/lsp/completion-resolve')
  completionResolve(
    @Param('orgId') orgId: string,
    @Body(LspCompletionResolveQuerySchema) body: LspCompletionResolveQueryBody,
  ): Promise<unknown> {
    return this.lspCompletionResolve.execute({ ...body, orgId });
  }

  @Get('orgs/:orgId/lsp/events')
  async events(
    @Param('orgId') orgId: string,
    @Query(LspEventsQuerySchema) query: { sourceId: string; worktreeId?: string },
  ): Promise<Response> {
    const lsp = this.lsp;
    const sourceRoot = await this.lspQuery.sourceRoot({
      orgId,
      sourceId: query.sourceId,
      worktreeId: query.worktreeId,
    });
    const encoder = new TextEncoder();
    let keepAlive: ReturnType<typeof setInterval> | undefined;
    let unsubscribe: (() => void) | undefined;
    let closed = false;
    const cleanup = () => {
      if (closed) {
        return;
      }
      closed = true;
      if (keepAlive) {
        clearInterval(keepAlive);
      }
      unsubscribe?.();
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const terminate = () => {
          cleanup();
          try {
            controller.close();
          } catch {}
        };
        const write = (data: string) => {
          if (closed) {
            return;
          }
          try {
            controller.enqueue(encoder.encode(`data: ${data}\n\n`));
          } catch {
            terminate();
          }
        };
        unsubscribe = lsp.onDiagnostics(orgId, (frame) => {
          if (frame.cwd === sourceRoot) {
            write(JSON.stringify(frame));
          }
        });
        if (closed) {
          unsubscribe();
          return;
        }
        keepAlive = setInterval(() => {
          if (closed) {
            return;
          }
          try {
            controller.enqueue(encoder.encode(': keep-alive\n\n'));
          } catch {
            terminate();
          }
        }, SSE_KEEP_ALIVE_MS);
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    });
  }
}
