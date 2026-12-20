import type { TriggerAgentMode, TriggerScripts, WorkspaceRef } from '@harnesys/contracts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { FireScriptContext } from './fire-script-context.ts';
import {
  type FireTarget,
  fireScriptsOf,
  fireTargetOf,
  scriptTargetOf,
  workflowTargetOf,
} from './fire-target.ts';
import type { FireTriggerInput } from './fire-trigger.use-case.ts';
import type { ScriptTriggerTarget, WorkflowTriggerTarget } from './trigger-target.schema.ts';

export type FirePreparation =
  | { kind: 'suppressed'; reason: 'no_target' | 'no-scripts' }
  | { kind: 'workflow'; target: WorkflowTriggerTarget }
  | { kind: 'run'; context: FireScriptContext; mode: TriggerAgentMode };

export interface PrepareFireDeps {
  applyWorkspace(orgId: string, threadId: string, workspace: WorkspaceRef): Promise<void>;
  warnScripts(reason: 'invalid' | 'unacknowledged'): void;
}

export async function prepareFire(input: {
  resolved: FireTriggerInput;
  instance: TriggerInstanceRow;
  now: number;
  deps: PrepareFireDeps;
}): Promise<FirePreparation> {
  const { resolved, instance, now, deps } = input;
  const resolvedTargets = resolveTargets(instance);
  if (resolvedTargets.kind === 'suppressed' || resolvedTargets.kind === 'workflow') {
    return resolvedTargets;
  }
  const { target, scriptTarget } = resolvedTargets;
  if (scriptTarget === null && target.workspace !== undefined && target.threadId !== undefined) {
    await deps.applyWorkspace(resolved.orgId, target.threadId, target.workspace);
  }
  const scripts = fireScriptsOf(scriptTarget?.scripts ?? target.scripts, deps.warnScripts);
  if (scriptTarget !== null && !isRunnableScriptTarget(scripts)) {
    return { kind: 'suppressed', reason: 'no-scripts' };
  }
  const context: FireScriptContext = {
    input: resolved,
    instance,
    target,
    ...(target.threadId === undefined ? {} : { threadId: target.threadId }),
    ...(scriptTarget === null ? {} : { workspace: scriptTarget.workspace }),
    scripts,
    firedAt: new Date(now).toISOString(),
    now,
  };
  if (scriptTarget !== null) {
    return { kind: 'run', context, mode: 'never' };
  }
  return { kind: 'run', context, mode: scripts?.agent ?? 'always' };
}

function resolveTargets(
  instance: TriggerInstanceRow,
):
  | { kind: 'suppressed'; reason: 'no_target' | 'no-scripts' }
  | { kind: 'workflow'; target: WorkflowTriggerTarget }
  | { kind: 'targets'; target: FireTarget; scriptTarget: ScriptTriggerTarget | null } {
  const rawTarget = fireTargetOf(instance);
  const workflowTarget = workflowTargetOf(instance);
  if (workflowTarget !== null) {
    return { kind: 'workflow', target: workflowTarget };
  }
  if (rawTarget.kind === 'workflow') {
    return { kind: 'suppressed', reason: 'no_target' };
  }
  const scriptTarget = scriptTargetOf(instance);
  if (rawTarget.kind === 'script') {
    return scriptTarget === null
      ? { kind: 'suppressed', reason: 'no-scripts' }
      : {
          kind: 'targets',
          target: {
            kind: 'script',
            workspace: scriptTarget.workspace,
            scripts: scriptTarget.scripts,
          },
          scriptTarget,
        };
  }
  if (!rawTarget.threadId) {
    return { kind: 'suppressed', reason: 'no_target' };
  }
  return { kind: 'targets', target: rawTarget, scriptTarget: null };
}

function isRunnableScriptTarget(scripts: TriggerScripts | undefined): boolean {
  return scripts !== undefined && scripts.agent === 'never' && scripts.pre !== undefined;
}
