import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import {
  type WorkflowScriptPlacement,
  WorkflowScriptPlacementPort,
} from '../../../domain/workflow/run/workflow-script.port.ts';

/**
 * Default placement resolver for script steps. Local folder/cwd workspaces run on the
 * coordinator host; issue/worktree/source and remote host workspaces need an explicit
 * resolver and otherwise fail before an attempt with `workspace_unavailable`.
 */
@Injectable()
export class DefaultWorkflowScriptPlacementAdapter extends WorkflowScriptPlacementPort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async resolvePlacement(input: {
    orgId: string;
    workspace?: import('@harnesys/contracts').WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
    runId: string;
  }): Promise<WorkflowScriptPlacement> {
    if (input.cwd !== undefined) {
      return { kind: 'local', cwd: input.cwd };
    }
    const workspace = input.workspace;
    if (workspace === undefined) {
      return { kind: 'local', cwd: this.layout.ensureOrgWorkspaceSource(input.orgId) };
    }
    if (workspace.kind === 'folder') {
      if (workspace.hostId !== undefined) {
        return {
          kind: 'unavailable',
          message: `workspace folder on host ${workspace.hostId} cannot be placed on this coordinator`,
          details: { code: 'workspace_unavailable', hostId: workspace.hostId },
        };
      }
      return { kind: 'local', cwd: workspace.path };
    }
    if (workspace.kind === 'inherit' || workspace.kind === 'thread') {
      return { kind: 'local', cwd: this.layout.ensureOrgWorkspaceSource(input.orgId) };
    }
    return {
      kind: 'unavailable',
      message: `workspace ${workspace.kind} requires a source/issue/worktree resolver before running a script step`,
      details: { code: 'workspace_unavailable', workspaceKind: workspace.kind },
    };
  }
}
