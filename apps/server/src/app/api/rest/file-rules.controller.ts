import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type {
  CreateFileRuleBody,
  FileRulePublic,
  ListFileRulesResponse,
} from '@harnesys/contracts';
import { CreateFileRuleBodySchema } from '@harnesys/contracts';
import { CreateFileAccessRuleUseCase } from '../../application/file-access/create-file-access-rule.use-case.ts';
import { DeleteFileRuleUseCase } from '../../application/file-access/delete-file-rule.use-case.ts';
import { ListFileRulesUseCase } from '../../application/file-access/list-file-rules.use-case.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/file-rules')
export class FileRulesController {
  constructor(
    private readonly listRules: ListFileRulesUseCase,
    private readonly createRule: CreateFileAccessRuleUseCase,
    private readonly deleteRule: DeleteFileRuleUseCase,
  ) {}

  @Get()
  async list(@Param('orgId') orgId: string): Promise<ListFileRulesResponse> {
    return await this.listRules.execute({ orgId });
  }

  @UseGuards(OrgUpdateGuard)
  @Post()
  @HttpCode(201)
  async create(
    @Param('orgId') orgId: string,
    @Body(CreateFileRuleBodySchema) body: CreateFileRuleBody,
  ): Promise<FileRulePublic> {
    return await this.createRule.execute({ orgId, body });
  }

  @UseGuards(OrgUpdateGuard)
  @Delete(':ruleId')
  @HttpCode(204)
  async remove(@Param('orgId') orgId: string, @Param('ruleId') ruleId: string): Promise<void> {
    await this.deleteRule.execute({ orgId, ruleId });
  }
}
