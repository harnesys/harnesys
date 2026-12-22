import type { AgentPresetBody } from '@harnesys/contracts';
import { apiJson } from './client';

export function exportAgentPresetBody(orgId: string, agentId: string): Promise<AgentPresetBody> {
  return apiJson<AgentPresetBody>(
    `/api/orgs/${encodeURIComponent(orgId)}/agents/${encodeURIComponent(agentId)}/preset`,
  );
}
