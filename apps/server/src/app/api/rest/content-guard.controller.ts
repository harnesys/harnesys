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
import {
  type ClearGuardFindingsResponse,
  type ContentGuardStatus,
  type GuardFindingsQuery,
  GuardFindingsQuerySchema,
  type GuardInspection,
  type GuardScanBody,
  GuardScanBodySchema,
  type GuardTrustedPathBody,
  GuardTrustedPathBodySchema,
  type ListGuardFindingsResponse,
  type ListGuardReleasesResponse,
  type ReleaseGuardFindingResponse,
  type RevokeGuardReleaseResponse,
  type UpdateContentGuardBody,
  UpdateContentGuardBodySchema,
} from '@harnesys/contracts';
import {
  GetContentGuardStatusUseCase,
  InspectContentGuardUseCase,
  TrustGuardPathUseCase,
  UpdateContentGuardUseCase,
} from '../../application/content-guard/content-guard.use-cases.ts';
import {
  ClearGuardFindingsUseCase,
  ListGuardFindingsUseCase,
  ListGuardReleasesUseCase,
  ReleaseGuardFindingUseCase,
  RevokeGuardFindingUseCase,
  RevokeGuardReleaseUseCase,
} from '../../application/content-guard/guard-findings.use-cases.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/content-guard')
export class ContentGuardController {
  constructor(
    private readonly status: GetContentGuardStatusUseCase,
    private readonly update: UpdateContentGuardUseCase,
    private readonly inspect: InspectContentGuardUseCase,
    private readonly trustPath: TrustGuardPathUseCase,
    private readonly listFindings: ListGuardFindingsUseCase,
    private readonly clearFindings: ClearGuardFindingsUseCase,
    private readonly releaseFinding: ReleaseGuardFindingUseCase,
    private readonly revokeFinding: RevokeGuardFindingUseCase,
    private readonly listReleases: ListGuardReleasesUseCase,
    private readonly revokeRelease: RevokeGuardReleaseUseCase,
  ) {}

  @Get()
  get(@Param('orgId') orgId: string): Promise<ContentGuardStatus> {
    return this.status.execute(orgId);
  }

  @UseGuards(OrgUpdateGuard)
  @Put()
  @HttpCode(200)
  put(
    @Param('orgId') orgId: string,
    @Body(UpdateContentGuardBodySchema) body: UpdateContentGuardBody,
  ): Promise<ContentGuardStatus> {
    return this.update.execute(orgId, body);
  }

  @UseGuards(OrgUpdateGuard)
  @Post('scan')
  @HttpCode(200)
  scan(
    @Param('orgId') orgId: string,
    @Body(GuardScanBodySchema) body: GuardScanBody,
  ): Promise<GuardInspection> {
    return this.inspect.execute(orgId, body);
  }

  @UseGuards(OrgUpdateGuard)
  @Post('trusted-paths')
  @HttpCode(200)
  trust(
    @Param('orgId') orgId: string,
    @Body(GuardTrustedPathBodySchema) body: GuardTrustedPathBody,
  ): Promise<ContentGuardStatus> {
    return this.trustPath.execute(orgId, body.path);
  }

  @Get('findings')
  list(
    @Param('orgId') orgId: string,
    @Query(GuardFindingsQuerySchema) query: GuardFindingsQuery,
  ): Promise<ListGuardFindingsResponse> {
    return this.listFindings.execute(orgId, query);
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('findings')
  clear(@Param('orgId') orgId: string): Promise<ClearGuardFindingsResponse> {
    return this.clearFindings.execute(orgId);
  }

  @UseGuards(OrgUpdateGuard)
  @Post('findings/:findingId/release')
  @HttpCode(200)
  release(
    @Param('orgId') orgId: string,
    @Param('findingId') findingId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ReleaseGuardFindingResponse> {
    return this.releaseFinding.execute({
      orgId,
      findingId,
      ...(principal.kind === 'user' ? { releasedBy: principal.userId } : {}),
    });
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('findings/:findingId/release')
  revoke(
    @Param('orgId') orgId: string,
    @Param('findingId') findingId: string,
  ): Promise<ReleaseGuardFindingResponse> {
    return this.revokeFinding.execute(orgId, findingId);
  }

  @Get('releases')
  releases(@Param('orgId') orgId: string): Promise<ListGuardReleasesResponse> {
    return this.listReleases.execute(orgId);
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('releases/:contentHash')
  revokeReleaseByHash(
    @Param('orgId') orgId: string,
    @Param('contentHash') contentHash: string,
  ): Promise<RevokeGuardReleaseResponse> {
    return this.revokeRelease.execute(orgId, contentHash);
  }
}
