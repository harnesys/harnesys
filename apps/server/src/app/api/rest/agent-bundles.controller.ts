import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type {
  AgentBundleAnalysis,
  AnalyzeAgentBundleBody,
  ImportAgentBundleBody,
  ImportAgentBundleResponse,
} from '@harnesys/contracts';
import { AnalyzeAgentBundleBodySchema, ImportAgentBundleBodySchema } from '@harnesys/contracts';
import { AnalyzeAgentBundleUseCase } from '../../application/agents/analyze-agent-bundle.use-case.ts';
import { ExportAgentBundleUseCase } from '../../application/agents/export-agent-bundle.use-case.ts';
import { ImportAgentBundleUseCase } from '../../application/agents/import-agent-bundle.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs/:orgId')
@UseGuards(OrgAccessGuard, DeskReadGuard)
export class AgentBundlesController {
  constructor(
    private readonly exportBundle: ExportAgentBundleUseCase,
    private readonly analyzeBundle: AnalyzeAgentBundleUseCase,
    private readonly importBundle: ImportAgentBundleUseCase,
  ) {}

  @Get('agents/:agentId/bundle')
  async download(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
  ): Promise<Response> {
    const bundle = await this.exportBundle.execute({ orgId, agentId });
    return new Response(JSON.stringify(bundle, null, 2), {
      headers: {
        'content-type': 'application/json',
        'content-disposition': `attachment; filename="${slugOf(bundle.agent.name)}.agent.json"`,
      },
    });
  }

  @Post('agent-bundles/analyze')
  @HttpCode(200)
  analyze(
    @Param('orgId') orgId: string,
    @Body(AnalyzeAgentBundleBodySchema) body: AnalyzeAgentBundleBody,
  ): Promise<AgentBundleAnalysis> {
    return this.analyzeBundle.execute({ orgId, bundle: body.bundle });
  }

  @Post('agent-bundles/import')
  @HttpCode(201)
  @UseGuards(DeskWriteGuard)
  import(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(ImportAgentBundleBodySchema) body: ImportAgentBundleBody,
  ): Promise<ImportAgentBundleResponse> {
    return this.importBundle.execute({
      orgId,
      principal,
      bundle: body.bundle,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.options !== undefined ? { options: body.options } : {}),
    });
  }
}

function slugOf(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'agent';
}
