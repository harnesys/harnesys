import type { WorkspaceRef } from '@harnesys/contracts';
import { codedRunError } from '../../domain/errors.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationInstance } from '../../ports/automation-admin.ts';
import { type AgentWorkspaceInput, AgentWorkspaceInputSchema } from '../../ports/sources.ts';
import type { AutomationToolsDeps } from './schemas.ts';

export type AutomationPathUnavailable = 'ssh' | 'other-host' | 'not-materialized' | 'unavailable';

export interface AutomationWorkspaceView {
  path?: string;
  sourceName: string | null;
  subpath?: string;
  host: string | null;
  pathUnavailable?: AutomationPathUnavailable;
}

export interface AutomationWorkspacePort {
  resolveWorkspace(scope: CapabilityScope, input: AgentWorkspaceInput): Promise<WorkspaceRef>;
  targetWorkspace(
    scope: CapabilityScope,
    target: Record<string, unknown>,
  ): Promise<AutomationWorkspaceView | null>;
}

function unavailableView(reason: AutomationPathUnavailable): AutomationWorkspaceView {
  return { sourceName: null, host: null, pathUnavailable: reason };
}

export async function resolveAutomationWorkspace(
  deps: AutomationToolsDeps,
  scope: CapabilityScope,
  raw: unknown,
): Promise<WorkspaceRef | undefined> {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = AgentWorkspaceInputSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issue === undefined ? '' : `${issue.path.join('.')}: ${issue.message}`;
    throw codedRunError(
      'automation_workspace_invalid',
      `workspace is invalid${at === '' ? '' : ` (${at})`} (automation_workspace_invalid)`,
    );
  }
  if (parsed.data.kind === 'inherit' || parsed.data.kind === 'thread') {
    return parsed.data;
  }
  const port = deps.workspace;
  if (port === undefined) {
    throw codedRunError(
      'RUN_HOST_UNKNOWN',
      'workspace path cannot be resolved: this host does not expose source path resolution',
    );
  }
  return await port.resolveWorkspace(scope, parsed.data);
}

export async function withWorkspaceView(
  deps: AutomationToolsDeps,
  scope: CapabilityScope,
  instance: AutomationInstance,
): Promise<AutomationInstance> {
  const target = instance.target;
  if (target === null || target.workspace === undefined || target.workspace === null) {
    return instance;
  }
  const next: Record<string, unknown> = { ...target };
  delete next.workspace;
  const port = deps.workspace;
  if (port === undefined) {
    return {
      ...instance,
      target: {
        ...next,
        workspace: unavailableView('unavailable'),
        workspaceUnavailable: 'this host does not expose source path resolution',
      },
    };
  }
  const view = await port.targetWorkspace(scope, target);
  return {
    ...instance,
    target: { ...next, workspace: view ?? unavailableView('not-materialized') },
  };
}
