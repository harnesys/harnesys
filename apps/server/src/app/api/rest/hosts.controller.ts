import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import {
  type CreateHostBody,
  CreateHostBodySchema,
  type DeleteHostQuery,
  DeleteHostQuerySchema,
  type GenerateHostKeyBody,
  GenerateHostKeyBodySchema,
  type GenerateHostKeyResult,
  type HostKeyEntry,
  type HostTestResult,
  type HostView,
  type ImportedSshHost,
  type ScanHostKeyBody,
  ScanHostKeyBodySchema,
  type TestHostBody,
  TestHostBodySchema,
  type TrustHostKeyBody,
  TrustHostKeyBodySchema,
  type UpdateHostBody,
  UpdateHostBodySchema,
} from '@harnesys/contracts';
import { CheckHostUseCase } from '../../application/hosts/check-host.use-case.ts';
import { CreateHostUseCase } from '../../application/hosts/create-host.use-case.ts';
import { DeleteHostUseCase } from '../../application/hosts/delete-host.use-case.ts';
import { GenerateSshKeyUseCase } from '../../application/hosts/generate-ssh-key.use-case.ts';
import { GetHostUseCase } from '../../application/hosts/get-host.use-case.ts';
import { ImportSshConfigUseCase } from '../../application/hosts/import-ssh-config.use-case.ts';
import { ListHostsUseCase } from '../../application/hosts/list-hosts.use-case.ts';
import { ScanHostKeyUseCase } from '../../application/hosts/scan-host-key.use-case.ts';
import { TestHostConnectionUseCase } from '../../application/hosts/test-host-connection.use-case.ts';
import { TrustHostKeyUseCase } from '../../application/hosts/trust-host-key.use-case.ts';
import { UpdateHostUseCase } from '../../application/hosts/update-host.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/hosts')
export class HostsController {
  constructor(
    private readonly listHosts: ListHostsUseCase,
    private readonly getHost: GetHostUseCase,
    private readonly createHost: CreateHostUseCase,
    private readonly updateHost: UpdateHostUseCase,
    private readonly deleteHost: DeleteHostUseCase,
    private readonly checkHost: CheckHostUseCase,
    private readonly generateKey: GenerateSshKeyUseCase,
    private readonly scanHostKey: ScanHostKeyUseCase,
    private readonly testHost: TestHostConnectionUseCase,
    private readonly trustHostKey: TrustHostKeyUseCase,
    private readonly importSshConfig: ImportSshConfigUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<HostView[]> {
    return this.listHosts.execute({ principal, orgId });
  }

  @Get('ssh-config')
  sshConfig(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): ImportedSshHost[] {
    return this.importSshConfig.execute({ principal, orgId });
  }

  @Post('scan-key')
  scanKey(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(ScanHostKeyBodySchema) body: ScanHostKeyBody,
  ): Promise<HostKeyEntry[]> {
    return this.scanHostKey.execute({ principal, orgId, host: body.host, port: body.port });
  }

  @Post('test')
  test(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(TestHostBodySchema) body: TestHostBody,
  ): Promise<HostTestResult> {
    return this.testHost.execute({
      principal,
      orgId,
      draft: { transport: body.transport, hostKeys: body.hostKeys },
    });
  }

  @Post('keys/generate')
  generateKeyPair(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(GenerateHostKeyBodySchema) body: GenerateHostKeyBody,
  ): Promise<GenerateHostKeyResult> {
    return this.generateKey.execute({
      principal,
      orgId,
      name: body.name,
      comment: body.comment,
    });
  }

  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateHostBodySchema) body: CreateHostBody,
  ): Promise<HostView> {
    return this.createHost.execute({ principal, orgId, body });
  }

  @Get(':hostId')
  get(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<HostView> {
    return this.getHost.execute({ principal, orgId, hostId });
  }

  @Patch(':hostId')
  update(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateHostBodySchema) body: UpdateHostBody,
  ): Promise<HostView> {
    return this.updateHost.execute({ principal, orgId, hostId, body });
  }

  @Delete(':hostId')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
    @Query(DeleteHostQuerySchema) query: DeleteHostQuery,
  ): Promise<void> {
    await this.deleteHost.execute({ principal, orgId, hostId, mode: query.mode });
  }

  @Post(':hostId/trust-key')
  trustKey(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
    @Body(TrustHostKeyBodySchema) body: TrustHostKeyBody,
  ): Promise<HostKeyEntry[]> {
    return this.trustHostKey.execute({
      principal,
      orgId,
      connectionId: hostId,
      fingerprints: body.fingerprints,
      confirmChanged: body.confirmChanged,
    });
  }

  @Post(':hostId/check')
  check(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<HostTestResult> {
    return this.checkHost.execute({ principal, orgId, hostId });
  }
}
