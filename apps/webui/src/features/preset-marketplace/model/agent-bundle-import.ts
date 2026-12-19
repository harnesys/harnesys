import type {
  AgentBundleDependency,
  AgentBundleDependencyKind,
  UpsertOrgMcpServerBody,
} from '@harnesys/contracts';

export function dependencyKindLabel(kind: AgentBundleDependencyKind): string {
  switch (kind) {
    case 'skill':
      return 'Skills';
    case 'mcp':
      return 'MCP servers';
    case 'plugin':
      return 'Plugins';
    case 'secret':
      return 'Vault entries';
    case 'source':
      return 'Sources';
    case 'mode':
      return 'Mode presets';
    case 'executionProfile':
      return 'Execution profiles';
    case 'department':
      return 'Primary units';
    case 'workspace':
      return 'Workspace folders';
  }
}

export function skillSearchTerm(name: string): string {
  const index = name.indexOf(':');
  return index > 0 ? name.slice(index + 1) : name;
}

export function mcpBodyOf(dependency: AgentBundleDependency): UpsertOrgMcpServerBody | null {
  const server = dependency.mcpServer;
  if (server === undefined) {
    return null;
  }
  const body: UpsertOrgMcpServerBody = {
    transport: server.transport,
    ...(server.enabled !== undefined ? { enabled: server.enabled } : {}),
    ...(server.command !== undefined ? { command: server.command } : {}),
    ...(server.args !== undefined ? { args: server.args } : {}),
    ...(server.env !== undefined ? { env: server.env } : {}),
    ...(server.url !== undefined ? { url: server.url } : {}),
    ...(server.headers !== undefined ? { headers: server.headers } : {}),
  };
  return body;
}

export function mcpEndpointSummary(dependency: AgentBundleDependency): string {
  const server = dependency.mcpServer;
  if (server === undefined) {
    return 'No definition in the bundle';
  }
  if (server.transport === 'stdio') {
    const args = server.args?.length ? ` ${server.args.join(' ')}` : '';
    return `${server.command ?? ''}${args}`;
  }
  return server.url ?? '';
}

export function isActionableMissing(dependency: AgentBundleDependency): boolean {
  return dependency.status === 'missing' || dependency.status === 'conflict';
}

export function dependencyStatusLabel(dependency: AgentBundleDependency): string {
  if (dependency.status === 'ready') {
    return 'Ready';
  }
  if (dependency.status === 'bundled') {
    return 'Bundled';
  }
  if (dependency.status === 'conflict') {
    return 'Conflict';
  }
  return 'Missing';
}
