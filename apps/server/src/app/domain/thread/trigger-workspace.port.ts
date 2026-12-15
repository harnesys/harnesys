import type { WorkspaceRef } from '@harnesys/contracts';

export interface TriggerWorkspaceInput {
  orgId: string;
  threadId: string;
  workspace: WorkspaceRef;
}

export interface TriggerWorkspaceAssertInput {
  orgId: string;
  workspace: WorkspaceRef;
}

export abstract class TriggerWorkspacePort {
  abstract assert(input: TriggerWorkspaceAssertInput): Promise<void>;
  abstract apply(input: TriggerWorkspaceInput): Promise<boolean>;
}
