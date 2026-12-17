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
  CreateEvalVariantBody,
  EvalPromotionListResponse,
  EvalVariantDiff,
  EvalVariantListQuery,
  EvalVariantListResponse,
  EvalVariantView,
  PromoteEvalVariantBody,
  PromoteEvalVariantResponse,
} from '@harnesys/contracts';
import {
  CreateEvalVariantBodySchema,
  EvalVariantListQuerySchema,
  PromoteEvalVariantBodySchema,
} from '@harnesys/contracts';
import { CreateEvalVariantUseCase } from '../../application/eval/create-eval-variant.use-case.ts';
import { DeleteEvalVariantUseCase } from '../../application/eval/delete-eval-variant.use-case.ts';
import { DiffEvalVariantUseCase } from '../../application/eval/diff-eval-variant.use-case.ts';
import { GetEvalVariantUseCase } from '../../application/eval/get-eval-variant.use-case.ts';
import { ListEvalVariantPromotionsUseCase } from '../../application/eval/list-eval-variant-promotions.use-case.ts';
import { ListEvalVariantsUseCase } from '../../application/eval/list-eval-variants.use-case.ts';
import { PromoteEvalVariantUseCase } from '../../application/eval/promote-eval-variant.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals/variants')
export class EvalVariantController {
  constructor(
    private readonly listEvalVariants: ListEvalVariantsUseCase,
    private readonly listVariantPromotions: ListEvalVariantPromotionsUseCase,
    private readonly createEvalVariant: CreateEvalVariantUseCase,
    private readonly getEvalVariant: GetEvalVariantUseCase,
    private readonly deleteEvalVariant: DeleteEvalVariantUseCase,
    private readonly diffEvalVariant: DiffEvalVariantUseCase,
    private readonly promoteEvalVariant: PromoteEvalVariantUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(EvalVariantListQuerySchema) query: EvalVariantListQuery,
  ): Promise<EvalVariantListResponse> {
    return this.listEvalVariants.execute({
      orgId,
      ...(query.sourceAgentId === undefined ? {} : { sourceAgentId: query.sourceAgentId }),
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateEvalVariantBodySchema) body: CreateEvalVariantBody,
  ): Promise<EvalVariantView> {
    return this.createEvalVariant.execute({
      orgId,
      principal,
      name: body.name,
      source: body.source,
      patch: body.patch,
    });
  }

  @Get(':variantId/diff')
  diff(
    @Param('orgId') orgId: string,
    @Param('variantId') variantId: string,
  ): Promise<EvalVariantDiff> {
    return this.diffEvalVariant.execute({ orgId, variantId });
  }

  @Get(':variantId/promotions')
  promotions(
    @Param('orgId') orgId: string,
    @Param('variantId') variantId: string,
  ): Promise<EvalPromotionListResponse> {
    return this.listVariantPromotions.execute({ orgId, variantId });
  }

  @Get(':variantId')
  get(
    @Param('orgId') orgId: string,
    @Param('variantId') variantId: string,
  ): Promise<EvalVariantView> {
    return this.getEvalVariant.execute({ orgId, variantId });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':variantId')
  @HttpCode(200)
  async remove(
    @Param('orgId') orgId: string,
    @Param('variantId') variantId: string,
  ): Promise<{ ok: true }> {
    await this.deleteEvalVariant.execute({ orgId, variantId });
    return { ok: true };
  }

  @UseGuards(DeskWriteGuard)
  @Post(':variantId/promote')
  @HttpCode(200)
  promote(
    @Param('orgId') orgId: string,
    @Param('variantId') variantId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(PromoteEvalVariantBodySchema) body: PromoteEvalVariantBody,
  ): Promise<PromoteEvalVariantResponse> {
    return this.promoteEvalVariant.execute({
      orgId,
      variantId,
      principal,
      target: body.target,
      confirm: body.confirm,
    });
  }
}
