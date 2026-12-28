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
  UseGuards,
} from '@harnesys/brix';
import {
  type CreateExternalPreviewBody,
  CreateExternalPreviewBodySchema,
  type CreateProxyPreviewBody,
  CreateProxyPreviewBodySchema,
  type CreateStaticPreviewBody,
  CreateStaticPreviewBodySchema,
  type DeletePreviewResponse,
  type ListPreviewPortsResponse,
  type ListPreviewsResponse,
  type PreviewSessionView,
} from '@harnesys/contracts';
import { CreateExternalPreviewUseCase } from '../../application/preview/create-external-preview.use-case.ts';
import { CreateProxyPreviewUseCase } from '../../application/preview/create-proxy-preview.use-case.ts';
import { CreateStaticPreviewUseCase } from '../../application/preview/create-static-preview.use-case.ts';
import { DeletePreviewUseCase } from '../../application/preview/delete-preview.use-case.ts';
import { ListPreviewPortsUseCase } from '../../application/preview/list-preview-ports.use-case.ts';
import { ListPreviewsUseCase } from '../../application/preview/list-previews.use-case.ts';
import { previewRequestOriginOf } from '../../application/preview/preview-request.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

@Controller('orgs/:orgId/previews')
@UseGuards(OrgAccessGuard)
export class PreviewController {
  constructor(
    private readonly listPreviews: ListPreviewsUseCase,
    private readonly listPreviewPorts: ListPreviewPortsUseCase,
    private readonly createStaticPreview: CreateStaticPreviewUseCase,
    private readonly createProxyPreview: CreateProxyPreviewUseCase,
    private readonly createExternalPreview: CreateExternalPreviewUseCase,
    private readonly deletePreview: DeletePreviewUseCase,
  ) {}

  @UseGuards(DeskWriteGuard)
  @Get('ports')
  async listPorts(): Promise<Response> {
    const result = await this.listPreviewPorts.execute();
    return noStoreJson(result);
  }

  @Get()
  async list(@Param('orgId') orgId: string, @Ctx() ctx: BrixContext): Promise<Response> {
    const result = this.listPreviews.execute({
      orgId,
      request: previewRequestOriginOf(ctx.req.raw),
    });
    return noStoreJson(result);
  }

  @UseGuards(DeskWriteGuard)
  @Post('static')
  @HttpCode(201)
  async createStatic(
    @Param('orgId') orgId: string,
    @Body(CreateStaticPreviewBodySchema) body: CreateStaticPreviewBody,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    const session = await this.createStaticPreview.execute({
      orgId,
      body,
      request: previewRequestOriginOf(ctx.req.raw),
    });
    return noStoreJson(session, 201);
  }

  @UseGuards(DeskWriteGuard)
  @Post('proxy')
  @HttpCode(201)
  async createProxy(
    @Param('orgId') orgId: string,
    @Body(CreateProxyPreviewBodySchema) body: CreateProxyPreviewBody,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    const session = this.createProxyPreview.execute({
      orgId,
      body,
      request: previewRequestOriginOf(ctx.req.raw),
    });
    return noStoreJson(session, 201);
  }

  @UseGuards(DeskWriteGuard)
  @Post('external')
  @HttpCode(201)
  async createExternal(
    @Param('orgId') orgId: string,
    @Body(CreateExternalPreviewBodySchema) body: CreateExternalPreviewBody,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    const session = await this.createExternalPreview.execute({
      orgId,
      body,
      request: previewRequestOriginOf(ctx.req.raw),
    });
    return noStoreJson(session, 201);
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string): Promise<Response> {
    const result = this.deletePreview.execute({ orgId, id });
    return noStoreJson(result);
  }
}

type PreviewJsonBody =
  | PreviewSessionView
  | ListPreviewsResponse
  | ListPreviewPortsResponse
  | DeletePreviewResponse;

function noStoreJson(body: PreviewJsonBody, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}
