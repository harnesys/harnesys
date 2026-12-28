import {
  Body,
  BodyLimit,
  Controller,
  Ctx,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@harnesys/brix';
import type {
  AddonPackageView,
  AddonPolicyView,
  AddonRescanResult,
  InstallPlan,
} from '@harnesys/contracts';
import { resolveL10n } from '@harnesys/sdk';
import type { Context } from 'hono';
import { z } from 'zod';
import { ConfirmInstallUseCase } from '../../application/addons/packages/confirm-install.use-case.ts';
import { PlanInstallUseCase } from '../../application/addons/packages/plan-install.use-case.ts';
import type { PruneResult } from '../../application/addons/packages/prune.use-case.ts';
import { PrunePackagesUseCase } from '../../application/addons/packages/prune.use-case.ts';
import { RemovePackageUseCase } from '../../application/addons/packages/remove-package.use-case.ts';
import { RescanPackagesUseCase } from '../../application/addons/packages/rescan-packages.use-case.ts';
import {
  MAX_UPLOAD_ARCHIVE_BYTES,
  UploadInstallArchiveUseCase,
} from '../../application/addons/packages/upload-install-archive.use-case.ts';
import { AddonException } from '../../domain/addons/errors.ts';
import type { AddonHostPolicy } from '../../domain/addons/permissions.ts';
import type { InstalledAddonPackage } from '../../domain/addons/ports/addon-package-catalog.port.ts';
import { AddonPackageCatalogPort } from '../../domain/addons/ports/addon-package-catalog.port.ts';
import { GrantPolicyPort } from '../../domain/addons/ports/grant-policy.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { AddonHostAdminGuard } from '../guards/addon-host-admin.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { brandingOf, manifestSummaryOf } from './addons-org-views.ts';

const PlanBodySchema = z.object({ source: z.string().min(1) });
const PolicyBodySchema = z.object({
  forbiddenPermissions: z.array(z.string()).optional(),
  forbiddenHosts: z.array(z.string()).optional(),
  allowedSources: z.array(z.string()).optional(),
  allowUnsandboxedExternal: z.boolean().optional(),
});

const ADDON_PACKAGE_UPLOAD_BODY_LIMIT_BYTES = MAX_UPLOAD_ARCHIVE_BYTES + 1024 * 1024;

@UseGuards(AddonHostAdminGuard)
@Controller('addons')
export class AddonsPackagesController {
  constructor(
    private readonly planInstall: PlanInstallUseCase,
    private readonly uploadInstallArchive: UploadInstallArchiveUseCase,
    private readonly confirmInstall: ConfirmInstallUseCase,
    private readonly rescanPackages: RescanPackagesUseCase,
    private readonly removePackage: RemovePackageUseCase,
    private readonly prunePackages: PrunePackagesUseCase,
    private readonly catalog: AddonPackageCatalogPort,
    private readonly policy: GrantPolicyPort,
  ) {}

  @Get('packages')
  list(): { items: AddonPackageView[] } {
    return { items: this.catalog.listInstalled().map((pkg) => this.viewOf(pkg)) };
  }

  @UseGuards(AddonHostAdminGuard)
  @Post('packages/rescan')
  rescan(@SessionPrincipal() principal: UserPrincipal): AddonRescanResult {
    return this.rescanPackages.execute({ actor: { kind: 'user', id: principal.userId } });
  }

  @Post('packages/plan')
  async plan(
    @SessionPrincipal() principal: UserPrincipal,
    @Body(PlanBodySchema) body: z.infer<typeof PlanBodySchema>,
  ): Promise<InstallPlan> {
    return await this.planInstall.execute({
      source: body.source,
      actor: { kind: 'user', id: principal.userId },
    });
  }

  @BodyLimit(ADDON_PACKAGE_UPLOAD_BODY_LIMIT_BYTES)
  @Post('packages/upload')
  async upload(
    @SessionPrincipal() principal: UserPrincipal,
    @Ctx() ctx: Context,
  ): Promise<InstallPlan> {
    const body = await ctx.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      throw new AddonException(
        'invalid_params',
        400,
        'Multipart form must include a "file" field with a .zip archive',
      );
    }
    return await this.uploadInstallArchive.execute({
      name: file.name || 'upload.zip',
      bytes: new Uint8Array(await file.arrayBuffer()),
      actor: { kind: 'user', id: principal.userId },
    });
  }

  @Post('packages/plan/:planId/confirm')
  async confirm(
    @SessionPrincipal() principal: UserPrincipal,
    @Param('planId') planId: string,
  ): Promise<InstallPlan> {
    return await this.confirmInstall.execute({
      planId,
      actor: { kind: 'user', id: principal.userId },
    });
  }

  @Delete('packages/:id/:version')
  async remove(
    @SessionPrincipal() principal: UserPrincipal,
    @Param('id') id: string,
    @Param('version') version: string,
  ): Promise<void> {
    await this.removePackage.execute({
      id,
      version,
      actor: { kind: 'user', id: principal.userId },
    });
  }

  @Post('packages/prune')
  async prune(@SessionPrincipal() principal: UserPrincipal): Promise<PruneResult> {
    return await this.prunePackages.execute({ kind: 'user', id: principal.userId });
  }

  @Get('policy')
  readPolicy(): AddonPolicyView {
    return this.normalize(this.policy.read());
  }

  @Put('policy')
  writePolicy(@Body(PolicyBodySchema) body: z.infer<typeof PolicyBodySchema>): AddonPolicyView {
    const next: AddonHostPolicy = {
      forbiddenPermissions:
        body.forbiddenPermissions === undefined ? undefined : [...body.forbiddenPermissions],
      forbiddenHosts: body.forbiddenHosts === undefined ? undefined : [...body.forbiddenHosts],
      allowedSources: body.allowedSources === undefined ? undefined : [...body.allowedSources],
      allowUnsandboxedExternal: body.allowUnsandboxedExternal,
    };
    this.policy.write(next);
    return this.normalize(this.policy.read());
  }

  private normalize(policy: AddonHostPolicy): AddonPolicyView {
    return {
      forbiddenPermissions: [...(policy.forbiddenPermissions ?? [])],
      forbiddenHosts: [...(policy.forbiddenHosts ?? [])],
      allowedSources: [...(policy.allowedSources ?? [])],
      allowUnsandboxedExternal: policy.allowUnsandboxedExternal ?? false,
    };
  }

  private viewOf(pkg: InstalledAddonPackage): AddonPackageView {
    return {
      id: pkg.id,
      version: pkg.version,
      digest: pkg.digest,
      source: pkg.source,
      trust: pkg.trust,
      title: resolveL10n(pkg.manifest.title, { locale: 'en' }),
      description: resolveL10n(pkg.manifest.description, { locale: 'en' }),
      ...brandingOf(pkg),
      manifest: manifestSummaryOf(pkg),
      warnings: [],
    };
  }
}
