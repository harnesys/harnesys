import type { PackCatalogEntry, PackRegistration, ToolPackIndex } from 'harnesys';
import { indexToolPacks, packCatalog } from 'harnesys';
import type { PackRegistryPort } from '../../domain/capabilities/pack-registry.port.ts';

export function orgPackRegistrations(registry: PackRegistryPort): PackRegistration[] {
  return registry.registrations();
}

export function orgToolPackIndex(
  registry: PackRegistryPort,
  hostTools?: Iterable<string>,
): ToolPackIndex {
  return indexToolPacks(
    orgPackRegistrations(registry).map((registration) => ({
      pack: registration.pack.name,
      tools: registration.pack.meta.tools.map((tool) => tool.name),
    })),
    hostTools,
  );
}

export function listOrgPackCatalog(registry: PackRegistryPort): PackCatalogEntry[] {
  return packCatalog(orgPackRegistrations(registry));
}

export function listOrgCatalogTools(registry: PackRegistryPort): Array<{
  name: string;
  description: string;
  group?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  defaultGate?: 'allow' | 'ask' | 'deny';
}> {
  const tools: Array<{
    name: string;
    description: string;
    group?: string;
    inputSchema?: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
    defaultGate?: 'allow' | 'ask' | 'deny';
  }> = [];
  const seen = new Set<string>();
  for (const pack of listOrgPackCatalog(registry)) {
    for (const tool of pack.tools) {
      if (seen.has(tool.name)) {
        continue;
      }
      seen.add(tool.name);
      tools.push({
        name: tool.name,
        description: tool.description,
        group: pack.name,
        ...(tool.inputSchema === undefined ? {} : { inputSchema: tool.inputSchema }),
        ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
        ...(tool.defaultGate === undefined ? {} : { defaultGate: tool.defaultGate }),
      });
    }
  }
  return tools;
}
