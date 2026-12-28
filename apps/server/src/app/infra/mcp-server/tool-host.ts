import { Injectable } from '@harnesys/brix';
import type { PermissionGrantsPort, PermissionMap, SkillRegistry, ToolDefinition } from 'harnesys';
import type { McpTokenPrincipal } from './scoped-token.ts';
import { executeMcpToolCall } from './tool-host.execute.ts';
import { listRegistrySkills, readRegistrySkill } from './tool-host.skills.ts';
import {
  type McpAuditEvent,
  type McpAuditSink,
  type McpHostTool,
  type McpHostToolResult,
  McpOrgToolHostPort,
  type McpOrgToolScope,
  type McpSkillDescriptor,
  type McpSkillResource,
  type McpToolAnnotations,
  type McpToolCallOptions,
  McpToolHost,
} from './tool-host.types.ts';

export * from './tool-host.types.ts';

function isToolExposed(input: {
  scope: McpOrgToolScope;
  principal: McpTokenPrincipal;
  name: string;
  def: ToolDefinition;
}): boolean {
  const exposure = input.scope.exposure?.[input.name] ?? input.def.exposure ?? 'direct';
  if (exposure !== 'deferred') {
    return true;
  }
  return input.principal.scopes.allowTools?.includes(input.name) === true;
}

function annotationsOf(def: ToolDefinition): McpToolAnnotations | undefined {
  const readOnly = def.sideEffect === 'pure' || def.sideEffect === 'read';
  const annotations = {
    readOnlyHint: readOnly,
    ...(def.sideEffect === 'destructive' ? { destructiveHint: true } : {}),
    ...(def.idempotent === true ? { idempotentHint: true } : {}),
  };
  return Object.keys(annotations).length > 0 ? annotations : undefined;
}

function metaOf(def: ToolDefinition): Record<string, unknown> | undefined {
  const meta = (def as ToolDefinition & { _meta?: unknown })._meta;
  if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) {
    return undefined;
  }
  return { ...(meta as Record<string, unknown>) };
}

export function toHostTool(def: ToolDefinition): McpHostTool {
  const annotations = annotationsOf(def);
  const meta = metaOf(def);
  return {
    name: def.name,
    description: def.description,
    inputSchema: { ...def.input },
    ...(def.outputSchema === undefined ? {} : { outputSchema: { ...def.outputSchema } }),
    ...(annotations === undefined ? {} : { annotations }),
    ...(meta === undefined ? {} : { _meta: meta }),
  };
}

async function emitAudit(audit: McpAuditSink | undefined, event: McpAuditEvent): Promise<void> {
  if (audit === undefined) {
    return;
  }
  try {
    await audit(event);
  } catch {
    // audit failures must not change host responses
  }
}

class OrgMcpToolHost extends McpToolHost {
  constructor(
    private readonly port: McpOrgToolHostPort,
    private readonly audit?: McpAuditSink,
  ) {
    super();
  }

  private async scopeOf(principal: McpTokenPrincipal): Promise<McpOrgToolScope | null> {
    try {
      return await this.port.resolveScopeTools(principal);
    } catch {
      return null;
    }
  }

  async listTools(principal: McpTokenPrincipal): Promise<McpHostTool[]> {
    const scope = await this.scopeOf(principal);
    if (scope === null) {
      return [];
    }
    return [...scope.registry.entries()]
      .filter(([name, def]) => isToolExposed({ scope, principal, name, def }))
      .map(([, def]) => toHostTool(def))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async callTool(
    principal: McpTokenPrincipal,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    options?: McpToolCallOptions,
  ): Promise<McpHostToolResult> {
    const scope = await this.scopeOf(principal);
    if (scope === null) {
      const message = `tool scope is unavailable for agent ${principal.agentId}`;
      await emitAudit(this.audit, {
        orgId: principal.orgId,
        tokenId: principal.tokenId,
        agentId: principal.agentId,
        ...(principal.threadId === undefined ? {} : { threadId: principal.threadId }),
        action: 'tool.call',
        resource: name,
        result: 'error',
        at: new Date().toISOString(),
        message,
      });
      return { result: message, isError: true };
    }
    const def = scope.registry.get(name);
    if (def !== undefined && !isToolExposed({ scope, principal, name, def })) {
      const message = `tool "${name}" is deferred and not enabled for this MCP token`;
      await emitAudit(this.audit, {
        orgId: principal.orgId,
        tokenId: principal.tokenId,
        agentId: principal.agentId,
        ...(principal.threadId === undefined ? {} : { threadId: principal.threadId }),
        action: 'tool.call',
        resource: name,
        result: 'denied',
        at: new Date().toISOString(),
        message,
      });
      return { result: message, isError: true };
    }
    return executeMcpToolCall({
      principal,
      name,
      args,
      registry: scope.registry,
      cwd: scope.cwd,
      ...(scope.threadDir === undefined ? {} : { threadDir: scope.threadDir }),
      permissions: scope.permissions,
      ...(scope.permissionGrants === undefined ? {} : { permissionGrants: scope.permissionGrants }),
      ...(scope.runId === undefined ? {} : { runId: scope.runId }),
      ...(signal === undefined ? {} : { signal }),
      ...(options?.elicit === undefined ? {} : { elicit: options.elicit }),
      ...(this.audit === undefined ? {} : { audit: this.audit }),
    });
  }

  async listSkills(principal: McpTokenPrincipal): Promise<McpSkillDescriptor[]> {
    const scope = await this.scopeOf(principal);
    if (scope === null) {
      return [];
    }
    return listRegistrySkills(scope.skills);
  }

  async readSkill(
    principal: McpTokenPrincipal,
    id: string,
    relPath?: string,
  ): Promise<McpSkillResource | null> {
    const scope = await this.scopeOf(principal);
    if (scope === null) {
      return null;
    }
    const resource = await readRegistrySkill(scope.skills, id, relPath);
    await emitAudit(this.audit, {
      orgId: principal.orgId,
      tokenId: principal.tokenId,
      agentId: principal.agentId,
      ...(principal.threadId === undefined ? {} : { threadId: principal.threadId }),
      action: 'skill.read',
      resource: relPath === undefined ? `skill:${id}` : `skill:${id}/${relPath}`,
      result: resource === null ? 'error' : 'ok',
      at: new Date().toISOString(),
    });
    return resource;
  }
}

export type McpOrgToolScopeResolver = (scope: McpTokenPrincipal) => Promise<McpOrgToolScope | null>;

class CallbackMcpOrgToolHostPort extends McpOrgToolHostPort {
  constructor(private readonly resolver: McpOrgToolScopeResolver) {
    super();
  }

  resolveScopeTools(scope: McpTokenPrincipal): Promise<McpOrgToolScope | null> {
    return this.resolver(scope);
  }
}

export function createMcpOrgToolHostPort(resolver: McpOrgToolScopeResolver): McpOrgToolHostPort {
  return new CallbackMcpOrgToolHostPort(resolver);
}

@Injectable()
export class UnavailableMcpOrgToolHostPort extends McpOrgToolHostPort {
  resolveScopeTools(): Promise<McpOrgToolScope | null> {
    return Promise.resolve(null);
  }
}

export interface CreateOrgMcpToolHostOptions {
  port?: McpOrgToolHostPort;
  resolveScopeTools?: McpOrgToolScopeResolver;
  audit?: McpAuditSink;
}

export function createOrgMcpToolHost(options: CreateOrgMcpToolHostOptions): McpToolHost {
  const port =
    options.port ??
    (options.resolveScopeTools === undefined
      ? undefined
      : createMcpOrgToolHostPort(options.resolveScopeTools));
  if (port === undefined) {
    throw new Error('createOrgMcpToolHost requires port or resolveScopeTools');
  }
  return new OrgMcpToolHost(port, options.audit);
}

export interface InMemoryMcpToolHostOptions {
  tools?: readonly ToolDefinition[] | Map<string, ToolDefinition>;
  permissions?: PermissionMap;
  permissionGrants?: PermissionGrantsPort;
  cwd?: string;
  skills?: SkillRegistry;
  audit?: McpAuditSink;
  resolveScopeTools?: McpOrgToolScopeResolver;
}

class FixedMcpOrgToolHostPort extends McpOrgToolHostPort {
  constructor(private readonly scope: McpOrgToolScope) {
    super();
  }

  resolveScopeTools(): Promise<McpOrgToolScope | null> {
    return Promise.resolve(this.scope);
  }
}

export class InMemoryMcpToolHost extends McpToolHost {
  private readonly delegate: OrgMcpToolHost;

  constructor(options: InMemoryMcpToolHostOptions) {
    super();
    const port =
      options.resolveScopeTools === undefined
        ? new FixedMcpOrgToolHostPort({
            registry: new Map(
              options.tools instanceof Map
                ? options.tools
                : (options.tools ?? []).map((tool) => [tool.name, tool] as const),
            ),
            cwd: options.cwd ?? process.cwd(),
            permissions: options.permissions ?? {},
            ...(options.permissionGrants === undefined
              ? {}
              : { permissionGrants: options.permissionGrants }),
            ...(options.skills === undefined ? {} : { skills: options.skills }),
          })
        : new CallbackMcpOrgToolHostPort(options.resolveScopeTools);
    this.delegate = new OrgMcpToolHost(port, options.audit);
  }

  listTools(scope: McpTokenPrincipal): Promise<McpHostTool[]> {
    return this.delegate.listTools(scope);
  }

  callTool(
    scope: McpTokenPrincipal,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    options?: McpToolCallOptions,
  ): Promise<McpHostToolResult> {
    return this.delegate.callTool(scope, name, args, signal, options);
  }

  listSkills(scope: McpTokenPrincipal): Promise<McpSkillDescriptor[]> {
    return this.delegate.listSkills(scope);
  }

  readSkill(
    scope: McpTokenPrincipal,
    id: string,
    relPath?: string,
  ): Promise<McpSkillResource | null> {
    return this.delegate.readSkill(scope, id, relPath);
  }
}
