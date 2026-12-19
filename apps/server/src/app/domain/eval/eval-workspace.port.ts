import type { EvalCaseWorkspace, WorkspaceRef } from '@harnesys/contracts';
import type { EvalArtifactManifest } from './eval-artifact.port.ts';

export { EVAL_WORKSPACE_OWNER_MARKER } from '@harnesys/contracts';

export interface EvalWorkspacePrepareInput {
  orgId: string;
  benchId: string;
  trialId: string;
  caseId?: string;
  workspace: EvalCaseWorkspace;
}

export interface EvalWorkspaceHandle {
  cwd: string;
  workspaceRef: WorkspaceRef | null;
  initialManifest: EvalArtifactManifest;
  cleanup(): Promise<void>;
}

export abstract class EvalWorkspacePort {
  abstract prepare(input: EvalWorkspacePrepareInput): Promise<EvalWorkspaceHandle>;
}
