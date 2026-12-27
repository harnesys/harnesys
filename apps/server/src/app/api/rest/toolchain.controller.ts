import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type {
  ToolchainLanguage,
  ToolchainRuntimeInstallBody,
  ToolchainRuntimeMutationResponse,
} from '@harnesys/contracts';
import { ToolchainLanguageSchema, ToolchainRuntimeInstallBodySchema } from '@harnesys/contracts';
import { GetToolchainDiscoveryUseCase } from '../../application/toolchain/get-toolchain-discovery.use-case.ts';
import { InstallRuntimeVersionUseCase } from '../../application/toolchain/install-runtime-version.use-case.ts';
import { RefreshToolchainUseCase } from '../../application/toolchain/refresh-toolchain.use-case.ts';
import { ReinstallRuntimeVersionUseCase } from '../../application/toolchain/reinstall-runtime-version.use-case.ts';
import { RemoveRuntimeVersionUseCase } from '../../application/toolchain/remove-runtime-version.use-case.ts';
import { UpdateRuntimeVersionUseCase } from '../../application/toolchain/update-runtime-version.use-case.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller()
export class ToolchainController {
  constructor(
    private readonly discovery: GetToolchainDiscoveryUseCase,
    private readonly refresh: RefreshToolchainUseCase,
    private readonly installRuntime: InstallRuntimeVersionUseCase,
    private readonly reinstallRuntime: ReinstallRuntimeVersionUseCase,
    private readonly updateRuntime: UpdateRuntimeVersionUseCase,
    private readonly removeRuntime: RemoveRuntimeVersionUseCase,
  ) {}

  @Get('orgs/:orgId/toolchain')
  show(@Param('orgId') orgId: string) {
    return this.discovery.execute({ orgId });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/toolchain/refresh')
  @HttpCode(200)
  reprobe(@Param('orgId') orgId: string) {
    return this.refresh.execute({ orgId });
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/toolchain/runtimes')
  @HttpCode(200)
  async install(
    @Param('orgId') orgId: string,
    @Body(ToolchainRuntimeInstallBodySchema) body: ToolchainRuntimeInstallBody,
  ): Promise<ToolchainRuntimeMutationResponse> {
    const runtime = await this.installRuntime.execute({
      orgId,
      language: body.language,
      version: body.version,
    });
    return { runtime, changed: true, discovery: await this.discovery.execute({ orgId }) };
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/toolchain/runtimes/:language/:runtimeId/reinstall')
  @HttpCode(200)
  async reinstall(
    @Param('orgId') orgId: string,
    @Param('language') language: string,
    @Param('runtimeId') runtimeId: string,
  ): Promise<ToolchainRuntimeMutationResponse> {
    const runtime = await this.reinstallRuntime.execute({
      orgId,
      language: languageOf(language),
      runtimeId,
    });
    return { runtime, changed: true, discovery: await this.discovery.execute({ orgId }) };
  }

  @UseGuards(OrgUpdateGuard)
  @Post('orgs/:orgId/toolchain/runtimes/:language/:runtimeId/update')
  @HttpCode(200)
  async update(
    @Param('orgId') orgId: string,
    @Param('language') language: string,
    @Param('runtimeId') runtimeId: string,
  ): Promise<ToolchainRuntimeMutationResponse> {
    const result = await this.updateRuntime.execute({
      orgId,
      language: languageOf(language),
      runtimeId,
    });
    return {
      runtime: result.runtime,
      changed: result.changed,
      discovery: await this.discovery.execute({ orgId }),
    };
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('orgs/:orgId/toolchain/runtimes/:language/:runtimeId')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('language') language: string,
    @Param('runtimeId') runtimeId: string,
  ): Promise<void> {
    await this.removeRuntime.execute({ orgId, language: languageOf(language), runtimeId });
  }
}

function languageOf(value: string): ToolchainLanguage {
  return ToolchainLanguageSchema.parse(value);
}
