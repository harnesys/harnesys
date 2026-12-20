import type { ScriptNode } from '@harnesys/contracts';
import { validateJsonSchemaValue } from 'harnesys';
import type { WorkflowScriptShell } from '../../../domain/fleet/workflow-script-run.port.ts';
import type { WorkflowScriptExecutorPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { issueIdOfWorkflowRun } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import {
  effectiveNodeWorkspace,
  itemWorktreeForPath,
} from './workflow-workspace.context.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface ScriptHandlerDeps {
  executor: WorkflowScriptExecutorPort;
  workspaces?: WorkflowWorkspaceResolverPort;
}

const TAIL_CHARS = 2000;

function scriptShellOf(value: string): WorkflowScriptShell {
  return value === 'zsh' || value === 'sh' || value === 'powershell' ? value : 'bash';
}

export async function scriptPreAttempt(input: {
  session: WorkflowExecutionSession;
  node: ScriptNode;
  pathKey: string;
  deps: ScriptHandlerDeps;
}): Promise<PreAttemptResult | PreAttemptDecline | PreAttemptFailure> {
  const { session, node, pathKey, deps } = input;
  const itemWorktree = await itemWorktreeForPath({
    session,
    pathKey,
    ...(deps.workspaces === undefined ? {} : { workspaces: deps.workspaces }),
  });
  const workspace = effectiveNodeWorkspace({
    ...(node.workspace === undefined ? {} : { workspace: node.workspace }),
    ...(itemWorktree === undefined ? {} : { itemWorktree }),
  });
  const issueId = issueIdOfWorkflowRun(session.run);
  const preflight = await deps.executor.preflight({
    orgId: session.run.orgId,
    runId: session.run.id,
    stepPathKey: pathKey,
    ...(workspace === undefined ? {} : { workspace }),
    ...(node.cwd === undefined ? {} : { cwd: node.cwd }),
    ...(issueId === undefined ? {} : { issueId }),
  });
  if (!preflight.ok) {
    return {
      kind: 'failed',
      error: {
        code: 'workspace_unavailable',
        message: preflight.message,
        nodeId: node.id,
        pathKey,
        ...(preflight.details === undefined ? {} : { details: preflight.details }),
      },
      stopReason: 'step-error',
    };
  }
  return { kind: 'ok' };
}

export async function executeScriptAttempt(
  ctx: AttemptContext,
  deps: ScriptHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as ScriptNode;
  if (node.inputSchema !== undefined) {
    const validation = validateJsonSchemaValue(node.inputSchema, ctx.input);
    if (!validation.ok) {
      return {
        kind: 'failed',
        error: {
          code: 'script_failed',
          message: `script input does not match inputSchema: ${validation.errors
            .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
            .join('; ')}`,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: { errors: validation.errors },
        },
        failureKind: 'failed',
      };
    }
  }
  const itemWorktree = await itemWorktreeForPath({
    session: ctx.session,
    pathKey: ctx.pathKey,
    ...(deps.workspaces === undefined ? {} : { workspaces: deps.workspaces }),
  });
  const workspace = effectiveNodeWorkspace({
    ...(node.workspace === undefined ? {} : { workspace: node.workspace }),
    ...(itemWorktree === undefined ? {} : { itemWorktree }),
  });
  const issueId = issueIdOfWorkflowRun(ctx.session.run);
  const outcome = await deps.executor.execute({
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    ...(workspace === undefined ? {} : { workspace }),
    ...(node.cwd === undefined ? {} : { cwd: node.cwd }),
    command: node.command,
    ...(node.args === undefined ? {} : { args: node.args }),
    shell: scriptShellOf(node.shell),
    env: {
      ...harnessEnv(ctx),
      ...(node.env ?? {}),
    },
    stdin: JSON.stringify(ctx.input ?? null),
    timeoutMs: node.timeoutS * 1000,
    ...(issueId === undefined ? {} : { issueId }),
  });
  switch (outcome.status) {
    case 'unavailable':
      return {
        kind: 'failed',
        error: {
          code: 'workspace_unavailable',
          message: outcome.message,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          ...(outcome.details === undefined ? {} : { details: outcome.details }),
        },
        failureKind: 'failed',
      };
    case 'timeout':
      return {
        kind: 'failed',
        error: {
          code: 'script_timeout',
          message: `script timed out after ${node.timeoutS}s`,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: {
            durationMs: outcome.durationMs,
            stdoutTail: tail(outcome.stdout),
            stderrTail: tail(outcome.stderr),
          },
        },
        failureKind: 'timeout',
      };
    case 'cancelled':
      return {
        kind: 'cancelled',
        error: {
          code: 'cancelled',
          message: outcome.reason ?? 'script step cancelled',
          nodeId: node.id,
          pathKey: ctx.pathKey,
        },
      };
    case 'failed':
      return {
        kind: 'failed',
        error: {
          code: 'script_failed',
          message: outcome.message,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: {
            exitCode: outcome.exitCode,
            durationMs: outcome.durationMs,
            stdoutTail: tail(outcome.stdout),
            stderrTail: tail(outcome.stderr),
            ...(outcome.details ?? {}),
          },
        },
        failureKind: 'failed',
      };
    case 'ok': {
      const parsed = parseOutput(outcome.stdout, node.outputSchema !== undefined);
      if (!parsed.ok) {
        return {
          kind: 'failed',
          error: {
            code: 'script_failed',
            message: `script stdout is not valid JSON: ${parsed.message}`,
            nodeId: node.id,
            pathKey: ctx.pathKey,
            details: { stdoutTail: tail(outcome.stdout), stderrTail: tail(outcome.stderr) },
          },
          failureKind: 'failed',
        };
      }
      return { kind: 'ok', output: parsed.value };
    }
  }
}

function parseOutput(
  stdout: string,
  requireJson: boolean,
): { ok: true; value: unknown } | { ok: false; message: string } {
  const text = stdout.trim();
  if (text.length === 0) {
    return { ok: true, value: null };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    if (!requireJson) {
      return { ok: true, value: stdout };
    }
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

function harnessEnv(ctx: AttemptContext): Record<string, string> {
  return {
    HARNESYS_WORKFLOW_ORG_ID: ctx.session.run.orgId,
    HARNESYS_WORKFLOW_RUN_ID: ctx.session.run.id,
    HARNESYS_WORKFLOW_STEP_PATH: ctx.pathKey,
    HARNESYS_WORKFLOW_ATTEMPT: String(ctx.attempt.attempt),
  };
}

function tail(text: string): string {
  return text.length <= TAIL_CHARS ? text : text.slice(text.length - TAIL_CHARS);
}
