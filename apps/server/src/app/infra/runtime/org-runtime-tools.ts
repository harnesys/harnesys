import {
  AskUserInterrupt,
  type CapabilityScope,
  type PackRegistration,
  type PermissionGrantsPort,
  type PermissionMap,
  runSingleToolCall,
  type ToolCallContext,
  type ToolCallResult,
  type ToolDefinition,
  WaitInterrupt,
} from 'harnesys';
import type {
  WorkflowToolCallOutcome,
  WorkflowToolCallRequest,
} from '../../domain/workflow/run/workflow-integration.port.ts';
import { runInHostToolScope } from './host-tool-scope.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { runTargetPermissionGrants } from './org-runtime-permission-rules.ts';
import {
  type InitiatorScopeDeps,
  resolveInitiatorWorkflowTools,
} from './org-runtime-tool-scope.ts';

class ToolTimeoutError extends Error {}

const AVAILABLE_TOOLS_LIMIT = 20;

function toolResultMessage(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  try {
    return JSON.stringify(result);
  } catch {
    return String(result);
  }
}

function permissionDeniedOutcome(
  message: string,
  details: Record<string, unknown> = {},
): WorkflowToolCallOutcome {
  return {
    status: 'failed',
    message,
    details: { code: 'permission_denied', ...details },
  };
}

function callContextOf(input: {
  request: WorkflowToolCallRequest;
  scope: CapabilityScope;
  cwd: string;
  registry: Map<string, ToolDefinition>;
  permissions: PermissionMap;
  permissionGrants?: PermissionGrantsPort;
  signal: AbortSignal;
}): ToolCallContext {
  const { request, scope, cwd, registry, permissions, permissionGrants, signal } = input;
  const threadId = request.threadId ?? `workflow:${request.runId}`;
  return {
    state: {},
    output: null,
    input: request.input,
    toolRegistry: registry,
    permissions,
    ...(permissionGrants === undefined ? {} : { permissionGrants }),
    paths: { cwd, allow: [cwd], write: [cwd], threadDir: cwd },
    signal,
    runId: request.runId,
    nodeId: request.stepPathKey,
    nodeExecutionId: `${request.runId}:${request.stepPathKey}:${request.attempt}`,
    sessionId: threadId,
    agentId: scope.agentId,
  };
}

function outcomeFromCall(input: { result: ToolCallResult; tool: string }): WorkflowToolCallOutcome {
  if (input.result.cancelled === true) {
    return { status: 'cancelled' };
  }
  if (input.result.isError) {
    return {
      status: 'failed',
      message: toolResultMessage(input.result.result),
      details: { code: 'tool_error', tool: input.tool },
    };
  }
  return { status: 'ok', output: input.result.result };
}

function failureOutcomeOf(input: {
  error: unknown;
  tool: string;
  timedOut: boolean;
  startedAt: number;
}): WorkflowToolCallOutcome {
  const { error, tool, timedOut, startedAt } = input;
  if (timedOut || error instanceof ToolTimeoutError) {
    return { status: 'timeout', durationMs: Math.max(0, Date.now() - startedAt) };
  }
  if (error instanceof AskUserInterrupt) {
    return permissionDeniedOutcome(
      `tool "${tool}" requires interactive permission: ${error.prompt}`,
      { tool },
    );
  }
  if (error instanceof WaitInterrupt) {
    return {
      status: 'failed',
      message: `tool "${tool}" requires interactive input during a workflow run`,
      details: { code: 'interactive_tool_unavailable', tool },
    };
  }
  return {
    status: 'failed',
    message: error instanceof Error ? error.message : String(error),
    details: { code: 'tool_error', tool },
  };
}

async function runRequest(input: {
  request: WorkflowToolCallRequest;
  scope: CapabilityScope;
  cwd: string;
  registry: Map<string, ToolDefinition>;
  permissions: PermissionMap;
  permissionGrants?: PermissionGrantsPort;
}): Promise<WorkflowToolCallOutcome> {
  const { request, scope, cwd, registry, permissions, permissionGrants } = input;
  const def = registry.get(request.name);
  if (def === undefined) {
    const names = [...registry.keys()].sort();
    return {
      status: 'failed',
      message: `tool "${request.name}" is not available in the workflow initiator's tool scope`,
      details: {
        code: 'tool_not_found',
        available: names.slice(0, AVAILABLE_TOOLS_LIMIT),
        availableTotal: names.length,
        hint:
          names.length > AVAILABLE_TOOLS_LIMIT
            ? `available lists the first ${AVAILABLE_TOOLS_LIMIT} of ${names.length} tools granted to the initiator; call tools_catalog for the deployment catalog.`
            : 'available lists the tools granted to the initiator in its effective workflow scope.',
      },
    };
  }
  const startedAt = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutMs = Math.max(1, request.timeoutMs);
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort('tool timeout');
      reject(new ToolTimeoutError(`tool "${request.name}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  const ctx = callContextOf({
    request,
    scope,
    cwd,
    registry,
    permissions,
    ...(permissionGrants === undefined ? {} : { permissionGrants }),
    signal: controller.signal,
  });
  try {
    const done = await Promise.race([
      runSingleToolCall(
        {
          name: request.name,
          args: request.input,
          id: `${request.runId}:${request.stepPathKey}:${request.attempt}`,
        },
        ctx,
        0,
      ),
      timeout,
    ]);
    return outcomeFromCall({ result: done.result, tool: request.name });
  } catch (error) {
    return failureOutcomeOf({ error, tool: request.name, timedOut, startedAt });
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function createOrgToolInvoker(input: {
  deps: InitiatorScopeDeps & Pick<OrgRuntimeDeps, 'orgId' | 'layout' | 'machineConfig'>;
  plugin: OrgPluginWiring;
  packRegistrations: readonly PackRegistration[];
}): (request: WorkflowToolCallRequest) => Promise<WorkflowToolCallOutcome> {
  return async (request) => {
    const actor = request.actor;
    if (actor === undefined || actor.kind !== 'agent') {
      return permissionDeniedOutcome(
        'workflow tool steps require an agent initiator with the requested tool granted in its effective scope',
        {},
      );
    }
    const agentId = actor.agentId ?? actor.id;
    const threadId = request.threadId ?? `workflow:${request.runId}`;
    const agent = await input.deps.agents.findById(request.orgId, agentId);
    const scope: CapabilityScope = {
      orgId: request.orgId,
      agentId,
      hostId: input.deps.machineConfig.get().id,
      sourceIds: agent?.sharedSourceIds ?? [],
      threadId,
      runId: request.runId,
      ...(agent?.name === undefined ? {} : { agentName: agent.name }),
    };
    input.deps.layout.ensureOrgDir(request.orgId);
    const cwd = input.deps.layout.orgDir(request.orgId);
    return await runInHostToolScope(scope, async () => {
      const resolved = await resolveInitiatorWorkflowTools({
        orgId: request.orgId,
        threadId,
        agentId,
        deps: input.deps,
        plugin: input.plugin,
        packRegistrations: input.packRegistrations,
      });
      if (!resolved.ok) {
        return { status: 'failed', message: resolved.message, details: resolved.details };
      }
      const permissionGrants = runTargetPermissionGrants(input.deps.permissionRules, request.orgId);
      return await runRequest({
        request,
        scope,
        cwd,
        registry: resolved.registry,
        permissions: resolved.permissions,
        ...(permissionGrants === undefined ? {} : { permissionGrants }),
      });
    });
  };
}
