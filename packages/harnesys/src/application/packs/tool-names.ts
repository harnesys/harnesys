import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { PackRegistration } from '../../domain/pack.ts';
import { toolActionNames } from '../../domain/tool-actions.ts';
import type { PermissionGate } from '../../ports/permissions.ts';
import { type ToolDefinition, toolOperationsFor } from '../../ports/tools.ts';
import { defaultGateForTool } from '../permissions.ts';
import { resolvePacks } from './registry.ts';
export interface PackCatalogToolAction {
  name: string;
  operations?: string[];
  defaultGate?: PermissionGate;
}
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
    actions?: PackCatalogToolAction[];
    defaultGate?: PermissionGate;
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
function actionsOfTool(tool: ToolDefinition): PackCatalogToolAction[] | undefined {
  const names = toolActionNames(tool.input);
  if (names.length === 0) {
    return undefined;
  }
  return names.map((name) => {
    const input = { action: name };
    let operations: string[] | undefined;
    try {
      operations = toolOperationsFor(tool, input);
    } catch {
      operations = tool.operations;
    }
    let defaultGate: PermissionGate;
    try {
      defaultGate = defaultGateForTool(tool, input);
    } catch {
      defaultGate = 'allow';
    }
    return {
      name,
      ...(operations === undefined ? {} : { operations: [...operations] }),
      defaultGate,
    };
  });
}

function toolDefaultGate(tool: ToolDefinition): PermissionGate {
  try {
    return defaultGateForTool(tool);
  } catch {
    return 'allow';
  }
}

interface ToolSchemaInfo {
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  actions?: PackCatalogToolAction[];
  defaultGate?: PermissionGate;
}

function stubPortValue(): unknown {
  const stub: unknown = new Proxy(() => {}, {
    get(_target, prop) {
      if (prop === Symbol.toPrimitive) {
        return () => '';
      }
      if (prop === 'then') {
        return undefined;
      }
      return stub;
    },
    apply: () => stub,
    construct: () => stub as object,
  });
  return stub;
}

function withStubPorts(ports: Record<string, unknown> | undefined): Record<string, unknown> {
  const stub = stubPortValue();
  return new Proxy(ports ?? {}, {
    get(target, prop, receiver) {
      if (prop in target) {
        return Reflect.get(target, prop, receiver);
      }
      if (prop === 'then') {
        return undefined;
      }
      if (prop === Symbol.toPrimitive) {
        return () => '';
      }
      return stub;
    },
  });
}

function collectToolSchemas(
  r: PackRegistration,
  ports: Record<string, unknown>,
  schemas: Map<string, ToolSchemaInfo>,
  onlyMissing: boolean,
): void {
  const out = r.pack.create({
    ports,
    spec: {},
    scope: r.resolveScope?.() ?? {
      orgId: '_',
      agentId: '_',
      sourceIds: [],
      threadId: '_',
    },
  });
  for (const tool of out.tools ?? []) {
    if (onlyMissing && schemas.has(tool.name)) {
      continue;
    }
    const actions = actionsOfTool(tool);
    schemas.set(tool.name, {
      ...(tool.input !== null && typeof tool.input === 'object' && !Array.isArray(tool.input)
        ? { input: tool.input as Record<string, unknown> }
        : {}),
      ...(tool.outputSchema !== null &&
      typeof tool.outputSchema === 'object' &&
      !Array.isArray(tool.outputSchema)
        ? { output: tool.outputSchema as Record<string, unknown> }
        : {}),
      ...(actions === undefined ? {} : { actions }),
      defaultGate: toolDefaultGate(tool),
    });
  }
}

function createdToolSchemas(r: PackRegistration): Map<string, ToolSchemaInfo> {
  const schemas = new Map<string, ToolSchemaInfo>();
  const ports = (r.ports ?? {}) as Record<string, unknown>;
  try {
    collectToolSchemas(r, ports, schemas, false);
  } catch {
    // Some catalog views run without host ports; the fallback below still extracts schemas.
  }
  const missing = r.pack.meta.tools.some(
    (metaTool) => schemas.get(metaTool.name)?.input === undefined,
  );
  if (missing) {
    try {
      collectToolSchemas(r, withStubPorts(ports), schemas, true);
    } catch {
      // Packs that need real runtime ports for schema creation stay without schemas.
    }
  }
  return schemas;
}

function catalogTools(r: PackRegistration): Array<{
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  actions?: PackCatalogToolAction[];
  defaultGate?: PermissionGate;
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
        ...(schema?.actions === undefined ? {} : { actions: schema.actions }),
        defaultGate: schema?.defaultGate ?? 'allow',
      };
    });
  }
  return [...created.entries()].map(([name, schema]) => ({
    name,
    description: r.pack.meta.tools.find((tool) => tool.name === name)?.description ?? name,
    ...(schema.input === undefined ? {} : { inputSchema: schema.input }),
    ...(schema.output === undefined ? {} : { outputSchema: schema.output }),
    ...(schema.actions === undefined ? {} : { actions: schema.actions }),
    defaultGate: schema.defaultGate ?? 'allow',
  }));
}
