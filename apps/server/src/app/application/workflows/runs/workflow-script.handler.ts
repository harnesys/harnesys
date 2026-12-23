import type { ScriptNode, WorkflowErrorCode } from '@harnesys/contracts';
import { renderTemplate, validateJsonSchemaValue, type WorkflowExpressionContext } from 'harnesys';
import type { WorkflowScriptShell } from '../../../domain/fleet/workflow-script-run.port.ts';
import type { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { WorkflowVaultSecretMissingError } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import {
  redactWorkflowSecretDetails,
  redactWorkflowSecretText,
  resolveWorkflowScriptVaultEnv,
  type WorkflowVaultSecretValue,
} from '../../../domain/workflow/definition/workflow-vault-resolver.ts';
import type {
  WorkflowScriptExecutorPort,
  WorkflowScriptRunOutcome,
} from '../../../domain/workflow/run/workflow-script.port.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { issueIdOfWorkflowRun } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import { effectiveNodeWorkspace, itemWorktreeForPath } from './workflow-workspace.context.ts';

export interface ScriptHandlerDeps {
  executor: WorkflowScriptExecutorPort;
  secrets: SecretStorePort;
  workspaces?: WorkflowWorkspaceResolverPort;
}

const TAIL_CHARS = 2000;

function scriptShellOf(value: string): WorkflowScriptShell {
  return value === 'zsh' || value === 'sh' || value === 'powershell' ? value : 'bash';
}

function preflightFailureCode(details: Record<string, unknown> | undefined): WorkflowErrorCode {
  const code = details?.code;
  if (code === 'cwd_not_found' || code === 'cwd_outside_workspace') {
    return code;
  }
  return 'workspace_unavailable';
}

export async function scriptPreAttempt(input: {
  session: WorkflowExecutionSession;
  node: ScriptNode;
  pathKey: string;
  expressionContext: WorkflowExpressionContext;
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
  const renderedCwd =
    node.cwd === undefined ? undefined : renderTemplate(node.cwd, input.expressionContext);
  const preflight = await deps.executor.preflight({
    orgId: session.run.orgId,
    runId: session.run.id,
    stepPathKey: pathKey,
    ...(workspace === undefined ? {} : { workspace }),
    ...(renderedCwd === undefined ? {} : { cwd: renderedCwd }),
    ...(issueId === undefined ? {} : { issueId }),
  });
  if (!preflight.ok) {
    return {
      kind: 'failed',
      error: {
        code: preflightFailureCode(preflight.details),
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
  const expressionContext = ctx.expressionContext;
  const renderedEnv = renderScriptEnv(node.env, expressionContext);
  let resolvedEnv: Record<string, string> = {};
  let secretValues: WorkflowVaultSecretValue[] = [];
  try {
    const resolved = await resolveWorkflowScriptVaultEnv({
      orgId: ctx.session.run.orgId,
      nodeId: node.id,
      env: renderedEnv ?? {},
      secrets: deps.secrets,
    });
    resolvedEnv = resolved.env;
    secretValues = resolved.secretValues;
  } catch (error) {
    if (error instanceof WorkflowVaultSecretMissingError) {
      return {
        kind: 'failed',
        error: {
          code: 'vault_secret_missing',
          message: error.message,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: { vaultKey: error.vaultKey, envKey: error.envKey },
        },
        failureKind: 'failed',
      };
    }
    throw error;
  }
  const outcome = await deps.executor.execute({
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    ...(workspace === undefined ? {} : { workspace }),
    ...(node.cwd === undefined ? {} : { cwd: renderTemplate(node.cwd, expressionContext) }),
    command: renderTemplate(node.command, expressionContext),
    ...(node.args === undefined
      ? {}
      : { args: node.args.map((arg) => renderTemplate(arg, expressionContext)) }),
    shell: scriptShellOf(node.shell),
    env: {
      ...resolvedEnv,
      ...harnessEnv(ctx),
    },
    stdin: JSON.stringify(ctx.input ?? null),
    timeoutMs: node.timeoutS * 1000,
    ...(issueId === undefined ? {} : { issueId }),
  });
  return scriptOutcomeResult(outcome, node, ctx.pathKey, secretValues);
}

function renderScriptEnv(
  env: Record<string, string> | undefined,
  context: WorkflowExpressionContext,
): Record<string, string> | undefined {
  if (env === undefined) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    out[key] = renderTemplate(value, context);
  }
  return out;
}

function scriptOutcomeResult(
  outcome: WorkflowScriptRunOutcome,
  node: ScriptNode,
  pathKey: string,
  secretValues: readonly WorkflowVaultSecretValue[],
): AttemptOutcome {
  const redactText = (text: string): string => redactWorkflowSecretText(text, secretValues);
  const stdout = 'stdout' in outcome ? redactText(outcome.stdout) : '';
  const stderr = 'stderr' in outcome ? redactText(outcome.stderr) : '';
  switch (outcome.status) {
    case 'unavailable':
      return {
        kind: 'failed',
        error: {
          code: 'workspace_unavailable',
          message: redactText(outcome.message),
          nodeId: node.id,
          pathKey,
          ...(outcome.details === undefined
            ? {}
            : { details: redactWorkflowSecretDetails(outcome.details, secretValues) }),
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
          pathKey,
          details: {
            durationMs: outcome.durationMs,
            stdoutTail: tail(stdout),
            stderrTail: tail(stderr),
          },
        },
        failureKind: 'timeout',
      };
    case 'cancelled':
      return {
        kind: 'cancelled',
        error: {
          code: 'cancelled',
          message:
            outcome.reason === undefined ? 'script step cancelled' : redactText(outcome.reason),
          nodeId: node.id,
          pathKey,
        },
      };
    case 'failed': {
      const details =
        outcome.details === undefined
          ? {}
          : redactWorkflowSecretDetails(outcome.details, secretValues);
      return {
        kind: 'failed',
        error: {
          code: 'script_failed',
          message: redactText(outcome.message),
          nodeId: node.id,
          pathKey,
          details: {
            exitCode: outcome.exitCode,
            durationMs: outcome.durationMs,
            stdoutTail: tail(stdout),
            stderrTail: tail(stderr),
            ...details,
          },
        },
        failureKind: 'failed',
      };
    }
    case 'ok': {
      const parsed = parseOutput(stdout, node.outputSchema !== undefined);
      if (!parsed.ok) {
        return {
          kind: 'failed',
          error: {
            code: 'script_failed',
            message: `script stdout is not valid JSON: ${parsed.message}`,
            nodeId: node.id,
            pathKey,
            details: { stdoutTail: tail(stdout), stderrTail: tail(stderr) },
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
