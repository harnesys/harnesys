import type { AgentRosterEntry, ExplainEntry, ToolExposure } from 'harnesys';
export interface AgentCapabilityRegistryEntry {
  name: string;
  exposure: ToolExposure;
  source: string;
  defaultGate?: 'allow' | 'ask' | 'deny';
}
export interface AgentToolsSummary {
  requested: string[];
  granted: string[];
  missing: string[];
}
export interface AgentCapabilityIssue {
  pack: string | null;
  reason: string;
}
export interface AgentCapabilitiesView {
  explain: ExplainEntry[];
  registry: AgentCapabilityRegistryEntry[];
  subagents: AgentRosterEntry[];
  issues?: AgentCapabilityIssue[];
  tools?: AgentToolsSummary;
}
