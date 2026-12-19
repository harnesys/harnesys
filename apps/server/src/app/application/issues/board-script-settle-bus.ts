import { Injectable } from '@harnesys/brix';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';

export type BoardScriptSettledListener = (orgId: string, run: IssueScriptRun) => void;

/** In-process notification that a board script step settled and its row is persisted. */
@Injectable()
export class BoardScriptSettleBus {
  private readonly listeners = new Set<BoardScriptSettledListener>();

  subscribe(listener: BoardScriptSettledListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(orgId: string, run: IssueScriptRun): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(orgId, run);
      } catch {
        // A listener failure must never break script settlement or other listeners.
      }
    }
  }
}
