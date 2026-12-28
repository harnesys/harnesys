import { randomUUID } from 'node:crypto';
import {
  AskUserInterrupt,
  type PermissionGrantsPort,
  type PermissionMap,
  runSingleToolCall,
  type ToolCallContext,
  type ToolDefinition,
  WaitInterrupt,
} from 'harnesys';
import type { McpTokenPrincipal } from './scoped-token.ts';
import type {
  McpAuditEvent,
  McpAuditResult,
  McpAuditSink,
  McpElicitationFn,
  McpElicitationRequest,
  McpElicitationResponse,
  McpHostToolResult,
} from './tool-host.types.ts';

export interface ExecuteMcpToolCallInput {
  principal: McpTokenPrincipal;
  name: string;
  args: Record<string, unknown>;
  registry: Map<string, ToolDefinition>;
  cwd: string;
  threadDir?: string;
  permissions: PermissionMap;
  permissionGrants?: PermissionGrantsPort;
  runId?: string;
  signal?: AbortSignal;
  elicit?: McpElicitationFn;
  audit?: McpAuditSink;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function emitAudit(audit: McpAuditSink | undefined, event: McpAuditEvent): Promise<void> {
  if (audit === undefined) {
    return;
  }
  try {
    await audit(event);
  } catch {
    // audit failures must not change tool outcomes
  }
}

function auditEventOf(input: {
  principal: McpTokenPrincipal;
  name: string;
  result: McpAuditResult;
  message?: string;
}): McpAuditEvent {
  const { principal, name, result, message } = input;
  return {
    orgId: principal.orgId,
    tokenId: principal.tokenId,
    agentId: principal.agentId,
    ...(principal.threadId === undefined ? {} : { threadId: principal.threadId }),
    action: 'tool.call',
    resource: name,
    result,
    at: new Date().toISOString(),
    ...(message === undefined ? {} : { message }),
  };
}

function callContextOf(input: ExecuteMcpToolCallInput, callId: string): ToolCallContext {
  const { principal, registry, cwd, threadDir, permissions, permissionGrants, runId, args } = input;
  const signal = input.signal ?? new AbortController().signal;
  const sessionId = principal.threadId ?? `mcp:${principal.tokenId}`;
  return {
    state: {},
    output: null,
    input: args,
    toolRegistry: registry,
    permissions,
    ...(permissionGrants === undefined ? {} : { permissionGrants }),
    paths: {
      cwd,
      allow: threadDir === undefined || threadDir === cwd ? [cwd] : [cwd, threadDir],
      write: [cwd],
      threadDir: threadDir ?? cwd,
    },
    signal,
    runId: runId ?? `mcp:${principal.tokenId}:${callId}`,
    nodeId: 'mcp',
    nodeExecutionId: callId,
    sessionId,
    agentId: principal.agentId,
  };
}

function isPermissionInterrupt(error: AskUserInterrupt): boolean {
  return error.source === 'permission' || error.source === 'approve';
}

function elicitRequestOf(
  error: AskUserInterrupt,
  input: ExecuteMcpToolCallInput,
): McpElicitationRequest {
  if (isPermissionInterrupt(error)) {
    return {
      message: error.prompt,
      requestedSchema: {
        type: 'object',
        properties: {
          approved: { type: 'boolean', title: 'Approve', default: true },
        },
        required: ['approved'],
      },
    };
  }
  const args = input.args;
  const prompt =
    typeof args.prompt === 'string' && args.prompt.trim() !== '' ? args.prompt : error.prompt;
  const rawOptions = Array.isArray(args.options) ? args.options : [];
  const optionRecords = rawOptions.filter(
    (entry): entry is { id: string; label: string } =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as { id?: unknown }).id === 'string' &&
      typeof (entry as { label?: unknown }).label === 'string',
  );
  const options = optionRecords.map((entry) => `${entry.label} (${entry.id})`);
  const enumIds =
    args.multi === true || optionRecords.length === 0
      ? undefined
      : optionRecords.map((entry) => entry.id);
  const enumNames = enumIds === undefined ? undefined : optionRecords.map((entry) => entry.label);
  return {
    message: prompt,
    requestedSchema: {
      type: 'object',
      properties: {
        answer: {
          type: 'string',
          title: 'Answer',
          ...(enumIds === undefined ? {} : { enum: enumIds }),
          ...(enumNames === undefined ? {} : { enumNames }),
          ...(options.length > 0 ? { description: `Options: ${options.join(', ')}` } : {}),
        },
      },
      required: ['answer'],
    },
  };
}

function resumePayloadOf(error: AskUserInterrupt, response: McpElicitationResponse): unknown {
  if (isPermissionInterrupt(error)) {
    return { approved: response.action === 'accept' && response.content.approved === true };
  }
  const answer =
    response.action === 'accept' && 'answer' in response.content ? response.content.answer : '';
  return { text: typeof answer === 'string' ? answer : String(answer ?? '') };
}

function declinedMessage(input: {
  name: string;
  error: AskUserInterrupt;
  response: McpElicitationResponse;
}): string {
  const { name, error, response } = input;
  if (isPermissionInterrupt(error)) {
    return `permission denied by user: ${error.prompt}`;
  }
  return response.action === 'decline'
    ? `user declined to answer ${name}`
    : `user did not answer ${name}`;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: MCP tool calls bridge interactive elicitation, audit and error mapping
export async function executeMcpToolCall(
  input: ExecuteMcpToolCallInput,
): Promise<McpHostToolResult> {
  const def = input.registry.get(input.name);
  if (def === undefined) {
    const message = `tool "${input.name}" is not available for agent ${input.principal.agentId}`;
    await emitAudit(
      input.audit,
      auditEventOf({ principal: input.principal, name: input.name, result: 'error', message }),
    );
    return { result: message, isError: true };
  }
  const callId = `${input.runId ?? 'mcp'}:${input.principal.tokenId}:${randomUUID()}`;
  const ctx = callContextOf(input, callId);
  let interrupts = 0;
  for (;;) {
    try {
      const done = await runSingleToolCall(
        { name: input.name, args: input.args, id: callId },
        ctx,
        0,
      );
      const result = done.result;
      const outcome: McpHostToolResult = {
        result: result.result,
        isError: result.isError === true,
        ...(result.cancelled === true ? { cancelled: true } : {}),
      };
      const auditResult: McpAuditResult = outcome.isError ? 'error' : 'ok';
      await emitAudit(
        input.audit,
        auditEventOf({
          principal: input.principal,
          name: input.name,
          result: auditResult,
          ...(outcome.isError ? { message: 'tool returned an error result' } : {}),
        }),
      );
      return outcome;
    } catch (error) {
      if (error instanceof AskUserInterrupt) {
        if (input.elicit !== undefined && interrupts < 8) {
          const response = await input.elicit(elicitRequestOf(error, input));
          if (response !== null) {
            interrupts += 1;
            if (response.action === 'accept') {
              const resume = resumePayloadOf(error, response);
              ctx.resume = resume;
              ctx.resumePayload = resume;
              ctx.resumeInterruptId = error.interruptId ?? `ask/${callId}`;
              continue;
            }
            const message = declinedMessage({ name: input.name, error, response });
            await emitAudit(
              input.audit,
              auditEventOf({
                principal: input.principal,
                name: input.name,
                result: 'denied',
                message,
              }),
            );
            return { result: message, isError: true };
          }
        }
        const message = isPermissionInterrupt(error)
          ? `permission denied: tool "${input.name}" requires interactive approval (${error.prompt})`
          : `tool "${input.name}" requires interactive user input (${error.prompt})`;
        await emitAudit(
          input.audit,
          auditEventOf({ principal: input.principal, name: input.name, result: 'denied', message }),
        );
        return { result: message, isError: true };
      }
      if (error instanceof WaitInterrupt) {
        const message = `tool "${input.name}" requires interactive input and is unavailable over MCP`;
        await emitAudit(
          input.audit,
          auditEventOf({
            principal: input.principal,
            name: input.name,
            result: 'error',
            message,
          }),
        );
        return { result: message, isError: true };
      }
      const message = errorMessage(error);
      await emitAudit(
        input.audit,
        auditEventOf({ principal: input.principal, name: input.name, result: 'error', message }),
      );
      return { result: message, isError: true };
    }
  }
}
