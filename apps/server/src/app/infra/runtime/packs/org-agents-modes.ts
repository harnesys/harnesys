import type { AgentCatalogMode } from 'harnesys';
import type { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';

export async function listAgentModes(
  modes: ModePresetRegistryPort | undefined,
  orgId: string,
): Promise<AgentCatalogMode[] | null> {
  if (modes === undefined) {
    return null;
  }
  const records = await modes.list(orgId);
  return records.map((record) => ({
    id: record.id,
    name: record.name,
    description: record.description,
  }));
}
