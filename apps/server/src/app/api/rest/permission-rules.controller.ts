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
  CreatePermissionRuleBody,
  ListPermissionRulesQuery,
  ListPermissionRulesResponse,
} from '@harnesys/contracts';
import {
  CreatePermissionRuleBodySchema,
  ListPermissionRulesQuerySchema,
} from '@harnesys/contracts';
import { CreatePermissionRuleUseCase } from '../../application/approvals/create-permission-rule.use-case.ts';
import { ListPermissionRulesUseCase } from '../../application/approvals/list-permission-rules.use-case.ts';
import { RevokePermissionRuleUseCase } from '../../application/approvals/revoke-permission-rule.use-case.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/permission-rules')
export class PermissionRulesController {
  constructor(
    private readonly listRules: ListPermissionRulesUseCase,
    private readonly createRule: CreatePermissionRuleUseCase,
    private readonly revokeRule: RevokePermissionRuleUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Query(ListPermissionRulesQuerySchema) query: ListPermissionRulesQuery,
  ): Promise<ListPermissionRulesResponse> {
    return await this.listRules.execute({ orgId, ...query });
  }

  @UseGuards(OrgUpdateGuard)
  @Post()
  async create(
    @Param('orgId') orgId: string,
    @Body(CreatePermissionRuleBodySchema) body: CreatePermissionRuleBody,
  ): Promise<void> {
    await this.createRule.execute({ orgId, body });
  }

  @UseGuards(OrgUpdateGuard)
  @Delete(':ruleId')
  @HttpCode(204)
  async remove(@Param('orgId') orgId: string, @Param('ruleId') ruleId: string): Promise<void> {
    await this.revokeRule.execute({ orgId, ruleId });
  }
}
