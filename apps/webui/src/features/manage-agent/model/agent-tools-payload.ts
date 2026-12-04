export type AgentToolsDraft = string[] | null | undefined;

export interface ToolsCreatePayload {
  tools?: string[];
}

export interface ToolsUpdatePayload {
  tools?: string[] | null;
}

export function createAgentToolsPayload(tools: AgentToolsDraft): ToolsCreatePayload {
  return Array.isArray(tools) ? { tools } : {};
}

export function updateAgentToolsPayload(tools: AgentToolsDraft): ToolsUpdatePayload {
  return tools === undefined ? {} : { tools };
}
