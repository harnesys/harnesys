import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  CreateEvalSuiteBody,
  CreateEvalSuiteVersionBody,
  DuplicateEvalSuiteBody,
  EvalPresetsResponse,
  EvalPresetView,
  EvalSuiteArtifact,
  EvalSuiteExportQuery,
  EvalSuitesResponse,
  EvalSuiteVersion,
  EvalSuiteView,
  ForkEvalPresetBody,
  GetEvalSuiteResponse,
  ImportEvalSuiteBody,
} from '@harnesys/contracts';
import {
  CreateEvalSuiteBodySchema,
  CreateEvalSuiteVersionBodySchema,
  DuplicateEvalSuiteBodySchema,
  EvalSuiteExportQuerySchema,
  ForkEvalPresetBodySchema,
  ImportEvalSuiteBodySchema,
} from '@harnesys/contracts';
import { CreateEvalSuiteUseCase } from '../../application/eval/create-eval-suite.use-case.ts';
import { CreateEvalSuiteVersionUseCase } from '../../application/eval/create-eval-suite-version.use-case.ts';
import { DeleteEvalSuiteUseCase } from '../../application/eval/delete-eval-suite.use-case.ts';
import { DuplicateEvalSuiteUseCase } from '../../application/eval/duplicate-eval-suite.use-case.ts';
import { ExportEvalSuiteUseCase } from '../../application/eval/export-eval-suite.use-case.ts';
import { ForkEvalPresetUseCase } from '../../application/eval/fork-eval-preset.use-case.ts';
import { GetEvalPresetUseCase } from '../../application/eval/get-eval-preset.use-case.ts';
import { GetEvalSuiteUseCase } from '../../application/eval/get-eval-suite.use-case.ts';
import { ImportEvalSuiteUseCase } from '../../application/eval/import-eval-suite.use-case.ts';
import { ListEvalPresetsUseCase } from '../../application/eval/list-eval-presets.use-case.ts';
import { ListEvalSuitesUseCase } from '../../application/eval/list-eval-suites.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals/suites')
export class EvalSuiteController {
  constructor(
    private readonly listEvalPresets: ListEvalPresetsUseCase,
    private readonly getEvalPreset: GetEvalPresetUseCase,
    private readonly listEvalSuites: ListEvalSuitesUseCase,
    private readonly getEvalSuite: GetEvalSuiteUseCase,
    private readonly createEvalSuite: CreateEvalSuiteUseCase,
    private readonly createEvalSuiteVersion: CreateEvalSuiteVersionUseCase,
    private readonly forkEvalPreset: ForkEvalPresetUseCase,
    private readonly duplicateEvalSuite: DuplicateEvalSuiteUseCase,
    private readonly importEvalSuite: ImportEvalSuiteUseCase,
    private readonly exportEvalSuite: ExportEvalSuiteUseCase,
    private readonly deleteEvalSuite: DeleteEvalSuiteUseCase,
  ) {}

  @Get('presets')
  presets(@Param('orgId') orgId: string): Promise<EvalPresetsResponse> {
    return this.listEvalPresets.execute({ orgId });
  }

  @Get('presets/:presetKey')
  preset(
    @Param('orgId') orgId: string,
    @Param('presetKey') presetKey: string,
  ): Promise<EvalPresetView> {
    return this.getEvalPreset.execute({ orgId, presetKey });
  }

  @Get()
  list(@Param('orgId') orgId: string): Promise<EvalSuitesResponse> {
    return this.listEvalSuites.execute({ orgId });
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateEvalSuiteBodySchema) body: CreateEvalSuiteBody,
  ): Promise<EvalSuiteView> {
    return this.createEvalSuite.execute({
      orgId,
      principal,
      name: body.name,
      description: body.description,
      definition: body.definition,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post('from-preset')
  @HttpCode(201)
  fork(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(ForkEvalPresetBodySchema) body: ForkEvalPresetBody,
  ): Promise<EvalSuiteView> {
    return this.forkEvalPreset.execute({
      orgId,
      principal,
      presetKey: body.presetKey,
      name: body.name,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post('import')
  @HttpCode(201)
  import(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(ImportEvalSuiteBodySchema) body: ImportEvalSuiteBody,
  ): Promise<EvalSuiteView> {
    return this.importEvalSuite.execute({ orgId, principal, artifact: body });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':suiteId/duplicate')
  @HttpCode(201)
  duplicate(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(DuplicateEvalSuiteBodySchema) body: DuplicateEvalSuiteBody,
  ): Promise<EvalSuiteView> {
    return this.duplicateEvalSuite.execute({
      orgId,
      suiteId,
      principal,
      name: body.name,
    });
  }

  @Get(':suiteId/versions')
  versions(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
  ): Promise<GetEvalSuiteResponse> {
    return this.getEvalSuite.execute({ orgId, suiteId });
  }

  @Get(':suiteId/versions/:version')
  version(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
    @Param('version') version: string,
  ): Promise<GetEvalSuiteResponse> {
    return this.getEvalSuite.execute({ orgId, suiteId, version: Number(version) });
  }

  @Get(':suiteId/export')
  export(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
    @Query(EvalSuiteExportQuerySchema) query: EvalSuiteExportQuery,
  ): Promise<EvalSuiteArtifact> {
    return this.exportEvalSuite.execute({
      orgId,
      suiteId,
      ...(query.version === undefined ? {} : { version: query.version }),
    });
  }

  @Get(':suiteId')
  get(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
  ): Promise<GetEvalSuiteResponse> {
    return this.getEvalSuite.execute({ orgId, suiteId });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':suiteId/versions')
  @HttpCode(201)
  createVersion(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateEvalSuiteVersionBodySchema) body: CreateEvalSuiteVersionBody,
  ): Promise<EvalSuiteVersion> {
    return this.createEvalSuiteVersion.execute({
      orgId,
      suiteId,
      principal,
      baseVersion: body.baseVersion,
      definition: body.definition,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':suiteId')
  @HttpCode(200)
  async remove(
    @Param('orgId') orgId: string,
    @Param('suiteId') suiteId: string,
  ): Promise<{ ok: true }> {
    await this.deleteEvalSuite.execute({ orgId, suiteId });
    return { ok: true };
  }
}
