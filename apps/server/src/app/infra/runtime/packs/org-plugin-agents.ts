import type { AgentCatalogSummary } from 'harnesys';
import type { PluginAgentEntry } from '../../../domain/plugin/plugin-runtime.port.ts';
import type { OrgPluginRuntimeSource } from '../org-plugin-wiring.ts';

export async function bundleAgents(
  plugins: OrgPluginRuntimeSource,
  orgId: string,
): Promise<PluginAgentEntry[]> {
  try {
    return (await plugins.bundle(orgId)).agents;
  } catch {
    return [];
  }
}

export function toPluginSummary(entry: PluginAgentEntry): AgentCatalogSummary {
  return {
    id: entry.id,
    name: entry.name,
    role: entry.name,
    instructions: entry.definition.prompts.main?.instructions ?? '',
    plugin: true,
  };
}
