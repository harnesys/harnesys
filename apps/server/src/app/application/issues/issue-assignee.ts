import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { IssueValidationException } from '../../domain/issue/issue.error.ts';

export async function knownAssigneeOf(
  agents: AgentRegistryPort,
  orgId: string,
  assigneeAgentId: string | null | undefined,
): Promise<string | null | undefined> {
  if (assigneeAgentId === undefined) {
    return undefined;
  }
  if (assigneeAgentId !== null && !(await agents.findById(orgId, assigneeAgentId))) {
    throw new IssueValidationException(`unknown assignee agent: ${assigneeAgentId}`);
  }
  return assigneeAgentId;
}
