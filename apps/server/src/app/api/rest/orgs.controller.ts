import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@harnesys/brix';
import {
  type CreateOrgBody,
  CreateOrgBodySchema,
  type MachineOrgEntry,
  type OrgSettings,
  type OrgSettingsPatch,
  OrgSettingsPatchSchema,
  type OrgsListResponse,
  type UpdateOrgBody,
  UpdateOrgBodySchema,
} from '@harnesys/contracts';
import { GetActiveHostUseCase } from '../../application/fleet/get-active-host.use-case.ts';
import { ActivateOrgUseCase } from '../../application/org-machine/activate-org.use-case.ts';
import { CreateRelayOrgUseCase } from '../../application/org-machine/create-relay-org.use-case.ts';
import { DeleteOrgUseCase } from '../../application/org-machine/delete-org.use-case.ts';
import { GetOrgSettingsUseCase } from '../../application/org-machine/get-org-settings.use-case.ts';
import { ListOrgsUseCase } from '../../application/org-machine/list-orgs.use-case.ts';
import { SetOrgSettingsUseCase } from '../../application/org-machine/set-org-settings.use-case.ts';
import { UpdateOrgUseCase } from '../../application/org-machine/update-org.use-case.ts';
import { type UserPrincipal } from '../../domain/identity/principal.ts';
import { serverVersion } from '../../domain/release/server-version.ts';
import { HostAdminGuard } from '../guards/host-admin.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs')
export class OrgsController {
  constructor(
    private readonly createRelayOrg: CreateRelayOrgUseCase,
    private readonly listOrgs: ListOrgsUseCase,
    private readonly activateOrg: ActivateOrgUseCase,
    private readonly updateOrg: UpdateOrgUseCase,
    private readonly deleteOrg: DeleteOrgUseCase,
    private readonly getOrgSettings: GetOrgSettingsUseCase,
    private readonly setOrgSettings: SetOrgSettingsUseCase,
    private readonly getActiveHost: GetActiveHostUseCase,
  ) {}

  @Get(':id/active-host')
  async activeHost(
    @Param('id') id: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<{ hostId: string; version: string }> {
    return {
      ...(await this.getActiveHost.execute({ orgId: id, principal })),
      version: serverVersion(),
    };
  }

  @Get()
  async list(@SessionPrincipal() principal: UserPrincipal): Promise<OrgsListResponse> {
    return await this.listOrgs.execute({ userId: principal.userId });
  }

  @UseGuards(HostAdminGuard)
  @Post()
  @HttpCode(201)
  async create(
    @Body(CreateOrgBodySchema) body: CreateOrgBody,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<MachineOrgEntry> {
    return await this.createRelayOrg.execute({
      name: body.name,
      userId: principal.userId,
      ...(body.workspacePath === undefined ? {} : { workspacePath: body.workspacePath }),
    });
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(UpdateOrgBodySchema) body: UpdateOrgBody,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<MachineOrgEntry> {
    return await this.updateOrg.execute({
      principal,
      orgId: id,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.color !== undefined ? { color: body.color } : {}),
    });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<void> {
    await this.deleteOrg.execute({ principal, orgId: id });
  }

  @Post(':id/activate')
  @HttpCode(204)
  activate(@Param('id') id: string, @SessionPrincipal() principal: UserPrincipal): void {
    this.activateOrg.execute({ principal, orgId: id });
  }

  @Get(':id/settings')
  async settings(
    @Param('id') id: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<OrgSettings> {
    return await this.getOrgSettings.execute({ orgId: id, principal });
  }

  @Patch(':id/settings')
  async updateSettings(
    @Param('id') id: string,
    @Body(OrgSettingsPatchSchema) body: OrgSettingsPatch,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<OrgSettings> {
    return await this.setOrgSettings.execute({ orgId: id, patch: body, principal });
  }
}
