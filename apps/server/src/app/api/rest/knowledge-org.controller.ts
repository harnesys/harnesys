import { Controller, Get, Param, Query, UseGuards } from '@harnesys/brix';
import type {
  KnowledgeIndexState,
  KnowledgeSearchResponse,
  KnowledgeSourceIndexConfig,
} from '@harnesys/studio-shared';
import { z } from 'zod';
import { ListKnowledgeIndexStatesUseCase } from '../../application/knowledge/list-knowledge-index-states.use-case.ts';
import { ListKnowledgeSourceIndexConfigsUseCase } from '../../application/knowledge/list-knowledge-source-index-configs.use-case.ts';
import { SearchOrgKnowledgeUseCase } from '../../application/knowledge/search-org-knowledge.use-case.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SourceReadGuard } from '../guards/org-capability.guard.ts';
import { SurfaceHostIdHeader } from '../surface-host.ts';
import { searchOrgKnowledgeQuery } from './knowledge.body.ts';

@UseGuards(OrgAccessGuard, SourceReadGuard)
@Controller('orgs/:orgId/knowledge')
export class KnowledgeOrgController {
  constructor(
    private readonly listIndexStates: ListKnowledgeIndexStatesUseCase,
    private readonly listSourceIndexConfigs: ListKnowledgeSourceIndexConfigsUseCase,
    private readonly searchOrg: SearchOrgKnowledgeUseCase,
  ) {}

  @Get('index-states')
  async indexStates(@Param('orgId') orgId: string): Promise<KnowledgeIndexState[]> {
    return await this.listIndexStates.execute({ orgId });
  }

  @Get('index-configs')
  async indexConfigs(@Param('orgId') orgId: string): Promise<KnowledgeSourceIndexConfig[]> {
    return await this.listSourceIndexConfigs.execute({ orgId });
  }

  @Get('search')
  async search(
    @Param('orgId') orgId: string,
    @Query(searchOrgKnowledgeQuery) query: z.infer<typeof searchOrgKnowledgeQuery>,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<KnowledgeSearchResponse> {
    return await this.searchOrg.execute({
      orgId,
      surfaceHostId,
      query: query.query,
      ...(query.sourceId === undefined ? {} : { sourceId: query.sourceId }),
      ...(query.dir === undefined ? {} : { dir: query.dir }),
      ...(query.limit === undefined ? {} : { limit: query.limit }),
    });
  }
}
