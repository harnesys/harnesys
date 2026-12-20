import { randomUUID } from 'node:crypto';

export abstract class WorkflowClockPort {
  abstract nowMs(): number;
  abstract newId(): string;
}

export class SystemWorkflowClock extends WorkflowClockPort {
  override nowMs(): number {
    return Date.now();
  }

  override newId(): string {
    return randomUUID();
  }
}
