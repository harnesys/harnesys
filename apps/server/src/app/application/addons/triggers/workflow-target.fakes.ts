import {
  type WorkflowTriggerStartInput,
  WorkflowTriggerStartPort,
  type WorkflowTriggerStartResult,
  type WorkflowTriggerTargetRef,
} from './workflow-target.ts';

export class FakeWorkflowTriggerStartPort extends WorkflowTriggerStartPort {
  readonly asserts: WorkflowTriggerTargetRef[] = [];
  readonly starts: WorkflowTriggerStartInput[] = [];
  assertError: Error | null = null;
  startError: Error | null = null;
  runId = 'run-wf-1';

  override async assertStartable(ref: WorkflowTriggerTargetRef): Promise<void> {
    this.asserts.push(ref);
    if (this.assertError !== null) {
      throw this.assertError;
    }
  }

  override async start(input: WorkflowTriggerStartInput): Promise<WorkflowTriggerStartResult> {
    this.starts.push(input);
    if (this.startError !== null) {
      throw this.startError;
    }
    return { runId: this.runId };
  }
}
