import { Injectable } from '@harnesys/brix';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';

export type BoardWorkflowSettledListener = (orgId: string, run: IssueWorkflowRun) => void;

/** In-process notification that a board workflow step settled and its row is persisted. */
@Injectable()
export class BoardWorkflowSettleBus {
  private readonly listeners = new Set<BoardWorkflowSettledListener>();

  subscribe(listener: BoardWorkflowSettledListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(orgId: string, run: IssueWorkflowRun): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(orgId, run);
      } catch {
        // A listener failure must never break workflow settlement or other listeners.
      }
    }
  }
}
