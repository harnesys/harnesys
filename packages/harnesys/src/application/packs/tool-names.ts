import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { PackRegistration } from '../../domain/pack.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { resolvePacks } from './registry.ts';
export interface PackCatalogEntry {
  name: string;
  version: string;
  description: string;
  icon?: string;
  hasSettings: boolean;
  tools: Array<{
    name: string;
    description: string;
    inputSchema?: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
  }>;
  skills: string[];
}
export function packTools(
  def: AgentDefinition,
  registrations: PackRegistration[],
): ToolDefinition[] {
  const { enabled } = resolvePacks(def, registrations);
  return enabled.flatMap((p) => {
    const out = p.reg.pack.create({
      ports: (p.reg.ports ?? {}) as Record<string, unknown>,
      spec: (p.config.spec ?? {}) as Record<string, unknown>,
      scope: p.reg.resolveScope?.() ?? {
        orgId: '_',
        agentId: '_',
        sourceIds: [],
        threadId: '_',
      },
    });
    return out.tools ?? [];
  });
}
export function packCatalog(registrations: PackRegistration[]): PackCatalogEntry[] {
  return [...registrations]
    .sort((a, b) => (a.pack.name < b.pack.name ? -1 : 1))
    .map((r) => ({
      name: r.pack.name,
      version: r.pack.version,
      description: r.pack.description,
      icon: r.pack.icon,
      hasSettings: r.pack.specSchema !== undefined,
      tools: catalogTools(r),
      skills: r.pack.meta.skills,
    }));
}
function createdToolSchemas(
  r: PackRegistration,
): Map<string, { input?: Record<string, unknown>; output?: Record<string, unknown> }> {
  const schemas = new Map<
    string,
    { input?: Record<string, unknown>; output?: Record<string, unknown> }
  >();
  try {
    const out = r.pack.create({
      ports: (r.ports ?? {}) as Record<string, unknown>,
      spec: {},
      scope: r.resolveScope?.() ?? {
        orgId: '_',
        agentId: '_',
        sourceIds: [],
        threadId: '_',
      },
    });
    for (const tool of out.tools ?? []) {
      schemas.set(tool.name, {
        ...(tool.input !== null && typeof tool.input === 'object' && !Array.isArray(tool.input)
          ? { input: tool.input as Record<string, unknown> }
          : {}),
        ...(tool.outputSchema !== null &&
        typeof tool.outputSchema === 'object' &&
        !Array.isArray(tool.outputSchema)
          ? { output: tool.outputSchema as Record<string, unknown> }
          : {}),
      });
    }
  } catch {
    return schemas;
  }
  return schemas;
}

function catalogTools(r: PackRegistration): Array<{
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}> {
  const created = createdToolSchemas(r);
  if (r.pack.meta.tools.length > 0) {
    return r.pack.meta.tools.map((t) => {
      const schema = created.get(t.name);
      return {
        name: t.name,
        description: t.description,
        ...(schema?.input === undefined ? {} : { inputSchema: schema.input }),
        ...(schema?.output === undefined ? {} : { outputSchema: schema.output }),
      };
    });
  }
  return [...created.entries()].map(([name, schema]) => ({
    name,
    description: r.pack.meta.tools.find((tool) => tool.name === name)?.description ?? name,
    ...(schema.input === undefined ? {} : { inputSchema: schema.input }),
    ...(schema.output === undefined ? {} : { outputSchema: schema.output }),
  }));
}
