export abstract class WorkflowRunKickPort {
  /** Best-effort wake-up for the coordinator after a state transition. */
  abstract kick(orgId: string, runId: string): void;
}
