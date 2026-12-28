import type { PermissionGrantsPort, PermissionMap, SkillRegistry, ToolDefinition } from 'harnesys';
import type { McpTokenPrincipal } from './scoped-token.ts';

export interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpHostTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: McpToolAnnotations;
  _meta?: Record<string, unknown>;
}

export interface McpHostToolResult {
  result: unknown;
  isError: boolean;
  cancelled?: boolean;
}

export interface McpSkillDescriptor {
  id: string;
  name: string;
  description: string;
  whenToUse?: string;
  origin?: string;
}

export interface McpSkillResource {
  id: string;
  path?: string;
  content: string;
  mimeType: string;
}

export type McpAuditResult = 'ok' | 'error' | 'denied';

export interface McpAuditEvent {
  orgId: string;
  tokenId: string;
  agentId: string;
  threadId?: string;
  action: 'tool.call' | 'skill.read';
  resource: string;
  result: McpAuditResult;
  at: string;
  message?: string;
}

export type McpAuditSink = (event: McpAuditEvent) => void | Promise<void>;

export interface McpElicitationRequest {
  message: string;
  requestedSchema: Record<string, unknown>;
}

export type McpElicitationResponse =
  | { action: 'accept'; content: Record<string, unknown> }
  | { action: 'decline' }
  | { action: 'cancel' };

export type McpElicitationFn = (
  request: McpElicitationRequest,
) => Promise<McpElicitationResponse | null>;

export interface McpToolCallOptions {
  elicit?: McpElicitationFn;
}

export interface McpOrgToolScope {
  registry: Map<string, ToolDefinition>;
  cwd: string;
  threadDir?: string;
  permissions: PermissionMap;
  permissionGrants?: PermissionGrantsPort;
  skills?: SkillRegistry;
  exposure?: Record<string, 'direct' | 'deferred'>;
  runId?: string;
}

export abstract class McpOrgToolHostPort {
  abstract resolveScopeTools(scope: McpTokenPrincipal): Promise<McpOrgToolScope | null>;
}

export abstract class McpToolHost {
  abstract listTools(scope: McpTokenPrincipal): Promise<McpHostTool[]>;
  abstract callTool(
    scope: McpTokenPrincipal,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    options?: McpToolCallOptions,
  ): Promise<McpHostToolResult>;
  abstract listSkills(scope: McpTokenPrincipal): Promise<McpSkillDescriptor[]>;
  abstract readSkill(
    scope: McpTokenPrincipal,
    id: string,
    relPath?: string,
  ): Promise<McpSkillResource | null>;
}
