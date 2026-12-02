import { Controller, Get, Param } from '@harnesys/brix';
import type { KnowledgeIndexState } from '@harnesys/studio-shared';
import { ListKnowledgeIndexStatesUseCase } from '../../application/knowledge/list-knowledge-index-states.use-case.ts';

@Controller('orgs/:orgId/knowledge')
export class KnowledgeOrgController {
  constructor(private readonly listIndexStates: ListKnowledgeIndexStatesUseCase) {}

  @Get('index-states')
  async indexStates(@Param('orgId') orgId: string): Promise<KnowledgeIndexState[]> {
    return await this.listIndexStates.execute({ orgId });
  }
}
