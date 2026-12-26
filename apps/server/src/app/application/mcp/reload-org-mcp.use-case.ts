import { Injectable } from '@harnesys/brix';
import type { ListOrgMcpConfigResponse } from '@harnesys/contracts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { GetOrgMcpConfigUseCase } from './get-org-mcp-config.use-case.ts';

export interface ReloadOrgMcpRequest {
  orgId: string;
}

@Injectable()
export class ReloadOrgMcpUseCase {
  constructor(
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly getConfig: GetOrgMcpConfigUseCase,
  ) {}

  async execute(request: ReloadOrgMcpRequest): Promise<ListOrgMcpConfigResponse> {
    this.pluginRuntime.invalidate(request.orgId);
    this.pluginRuntime.restartMcp(request.orgId);
    return this.getConfig.execute({ orgId: request.orgId });
  }
}
