import { AgentA2aIntegration } from './agent-a2a-integration';
import { AgentMcpIntegration } from './agent-mcp-integration';

export function AgentIntegrationsPane({ orgId, agentId }: { orgId: string; agentId: string }) {
  return (
    <div className="flex flex-col gap-4" data-testid="agent-integrations-pane">
      <AgentMcpIntegration orgId={orgId} agentId={agentId} />
      <AgentA2aIntegration orgId={orgId} agentId={agentId} />
    </div>
  );
}
