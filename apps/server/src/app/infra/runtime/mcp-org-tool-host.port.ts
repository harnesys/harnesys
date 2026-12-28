import { Injectable } from '@harnesys/brix';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { McpTokenPrincipal } from '../mcp-server/scoped-token.ts';
import { McpOrgToolHostPort, type McpOrgToolScope } from '../mcp-server/tool-host.types.ts';

@Injectable()
export class RuntimeMcpOrgToolHostPort extends McpOrgToolHostPort {
  constructor(private readonly executor: LocalExecutorPort) {
    super();
  }

  override async resolveScopeTools(scope: McpTokenPrincipal): Promise<McpOrgToolScope | null> {
    const resolved = await this.executor.resolveToolScope({
      orgId: scope.orgId,
      agentId: scope.agentId,
      ...(scope.threadId === undefined ? {} : { threadId: scope.threadId }),
    });
    if (resolved === null) {
      return null;
    }
    return {
      registry: resolved.registry,
      cwd: resolved.cwd,
      ...(resolved.threadDir === undefined ? {} : { threadDir: resolved.threadDir }),
      permissions: resolved.permissions,
      ...(resolved.permissionGrants === undefined
        ? {}
        : { permissionGrants: resolved.permissionGrants }),
      ...(resolved.skills === undefined ? {} : { skills: resolved.skills }),
      ...(resolved.exposure === undefined ? {} : { exposure: resolved.exposure }),
      ...(resolved.runId === undefined ? {} : { runId: resolved.runId }),
    };
  }
}
