import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@harnesys/brix';
import type {
  ListOrgMcpConfigResponse,
  ListOrgMcpResponse,
  SetOrgMcpServerStateBody,
  UpsertOrgMcpServerBody,
  UpsertOrgMcpServerResponse,
} from '@harnesys/contracts';
import { SetOrgMcpServerStateBodySchema, UpsertOrgMcpServerBodySchema } from '@harnesys/contracts';
import { DeleteOrgMcpServerUseCase } from '../../application/mcp/delete-org-mcp-server.use-case.ts';
import { GetOrgMcpUseCase } from '../../application/mcp/get-org-mcp.use-case.ts';
import { GetOrgMcpConfigUseCase } from '../../application/mcp/get-org-mcp-config.use-case.ts';
import { ReloadOrgMcpUseCase } from '../../application/mcp/reload-org-mcp.use-case.ts';
import { RestartOrgMcpServerUseCase } from '../../application/mcp/restart-org-mcp-server.use-case.ts';
import { SetOrgMcpServerStateUseCase } from '../../application/mcp/set-org-mcp-server-state.use-case.ts';
import { UpsertOrgMcpServerUseCase } from '../../application/mcp/upsert-org-mcp-server.use-case.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/mcp')
export class McpController {
  constructor(
    private readonly getMcp: GetOrgMcpUseCase,
    private readonly getConfig: GetOrgMcpConfigUseCase,
    private readonly upsertServer: UpsertOrgMcpServerUseCase,
    private readonly deleteServer: DeleteOrgMcpServerUseCase,
    private readonly setState: SetOrgMcpServerStateUseCase,
    private readonly reloadMcp: ReloadOrgMcpUseCase,
    private readonly restartServer: RestartOrgMcpServerUseCase,
  ) {}

  @Get()
  list(@Param('orgId') orgId: string): Promise<ListOrgMcpResponse> {
    return this.getMcp.execute({ orgId });
  }

  @Get('config')
  config(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListOrgMcpConfigResponse> {
    const includeSecrets =
      authorize(principal, 'org.update', { orgId }) ||
      authorize(principal, 'secret.read', { orgId });
    return this.getConfig.execute({ orgId, includeSecrets });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('reload')
  reload(@Param('orgId') orgId: string): Promise<ListOrgMcpConfigResponse> {
    return this.reloadMcp.execute({ orgId });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('servers/:serverId')
  upsert(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
    @Body(UpsertOrgMcpServerBodySchema) body: UpsertOrgMcpServerBody,
  ): Promise<UpsertOrgMcpServerResponse> {
    return this.upsertServer.execute({ orgId, serverId, body });
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('servers/:serverId')
  @HttpCode(204)
  remove(@Param('orgId') orgId: string, @Param('serverId') serverId: string): Promise<void> {
    return this.deleteServer.execute({ orgId, serverId });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('servers/:serverId/state')
  state(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
    @Body(SetOrgMcpServerStateBodySchema) body: SetOrgMcpServerStateBody,
  ): Promise<ListOrgMcpConfigResponse> {
    return this.setState.execute({ orgId, serverId, enabled: body.enabled });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('servers/:serverId/restart')
  restart(
    @Param('orgId') orgId: string,
    @Param('serverId') serverId: string,
  ): Promise<ListOrgMcpConfigResponse> {
    return this.restartServer.execute({ orgId, serverId });
  }
}
