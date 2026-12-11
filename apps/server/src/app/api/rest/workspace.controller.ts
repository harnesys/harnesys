import { Controller, Param, Post } from '@harnesys/brix';
import { EnsureWorkspaceUseCase } from '../../application/source/ensure-workspace.use-case.ts';

export interface EnsureWorkspaceResponse {
  ensured: boolean;
}

@Controller('orgs/:orgId/workspace')
export class WorkspaceController {
  constructor(private readonly ensureWorkspace: EnsureWorkspaceUseCase) {}

  @Post('ensure')
  async ensure(@Param('orgId') orgId: string): Promise<EnsureWorkspaceResponse> {
    return { ensured: await this.ensureWorkspace.execute(orgId) };
  }
}
