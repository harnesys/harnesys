import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import {
  type HostJob,
  type HostJobQuery,
  HostJobQuerySchema,
  type ProvisionHostBody,
  ProvisionHostBodySchema,
  type UninstallHostBody,
  UninstallHostBodySchema,
} from '@harnesys/contracts';
import { HostJobRunner } from '../../application/hosts/host-job-runner.ts';
import { ProvisionFleetNodeUseCase } from '../../application/hosts/provision-fleet-node.use-case.ts';
import { RestartFleetNodeUseCase } from '../../application/hosts/restart-fleet-node.use-case.ts';
import { UninstallFleetNodeUseCase } from '../../application/hosts/uninstall-fleet-node.use-case.ts';
import { UpdateFleetNodeUseCase } from '../../application/hosts/update-fleet-node.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/hosts')
export class HostJobsController {
  constructor(
    private readonly provision: ProvisionFleetNodeUseCase,
    private readonly update: UpdateFleetNodeUseCase,
    private readonly restart: RestartFleetNodeUseCase,
    private readonly uninstall: UninstallFleetNodeUseCase,
    private readonly runner: HostJobRunner,
  ) {}

  @Post(':hostId/fleet/provision')
  @HttpCode(202)
  provisionFleetNode(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
    @Body(ProvisionHostBodySchema) body: ProvisionHostBody,
  ): Promise<HostJob> {
    return this.provision.execute({ principal, orgId, hostId, body });
  }

  @Post(':hostId/fleet/update')
  @HttpCode(202)
  updateFleetNode(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<HostJob> {
    return this.update.execute({ principal, orgId, hostId });
  }

  @Post(':hostId/fleet/restart')
  @HttpCode(202)
  restartFleetNode(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<HostJob> {
    return this.restart.execute({ principal, orgId, hostId });
  }

  @Post(':hostId/fleet/uninstall')
  @HttpCode(202)
  uninstallFleetNode(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UninstallHostBodySchema) body: UninstallHostBody,
  ): Promise<HostJob> {
    return this.uninstall.execute({ principal, orgId, hostId, body });
  }

  @Get(':hostId/jobs/:jobId')
  job(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @Param('jobId') jobId: string,
    @SessionPrincipal() principal: Principal,
    @Query(HostJobQuerySchema) query: HostJobQuery,
  ): Promise<HostJob> {
    return this.runner.getJob({ principal, orgId, hostId, jobId, since: query.since });
  }
}
