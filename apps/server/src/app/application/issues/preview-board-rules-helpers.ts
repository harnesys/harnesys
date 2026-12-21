import type { ActorRef, BoardRuleInput } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { RuleEvent } from '../../domain/issue/rule-engine.types.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import type { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';

export interface PreviewWorkflowRun {
  ruleId: string;
  step: string;
  workflowId: string;
  workflowVersion: number | null;
  workflowName?: string;
  phase: 'gate' | 'effect';
  verdicts: string[];
}

export async function previewWorkflows(
  orgId: string,
  resolved: ResolvedFire,
  workflowDefinitions: WorkflowDefinitionLookupPort | undefined,
): Promise<PreviewWorkflowRun[]> {
  return await Promise.all(
    resolved.workflowRuns.map(async (run) => {
      let workflowName: string | undefined;
      try {
        const version = await workflowDefinitions?.resolvePublished({
          orgId,
          workflowId: run.workflowId,
          ...(run.workflowVersion === undefined ? {} : { versionNumber: run.workflowVersion }),
        });
        workflowName = version?.name;
      } catch {
        workflowName = undefined;
      }
      return {
        ruleId: run.ruleId,
        step: run.step,
        workflowId: run.workflowId,
        workflowVersion: run.workflowVersion ?? null,
        ...(workflowName === undefined ? {} : { workflowName }),
        phase: run.phase,
        verdicts: run.verdicts ?? [],
      };
    }),
  );
}

export function engineAttemptsStatusKey(
  event: RuleEvent | RuleEvent[],
  issueStatusKey: string,
): string {
  const events = Array.isArray(event) ? event : [event];
  const entered = events.find((row) => row.type === 'status_entered');
  return entered?.type === 'status_entered' ? entered.statusKey : issueStatusKey;
}

export function actorRefOf(snapshot: RuleDirectorySnapshot, actorId: string): ActorRef | null {
  const actor = snapshot.actors.find((row) => row.id === actorId);
  return actor === undefined ? null : toActorRef(actor);
}

export function rulesWithHypothetical(
  board: IssueBoardRecord,
  rule: BoardRuleInput,
  ruleId: string,
): BoardRuleRecord[] {
  const record: BoardRuleRecord = {
    ...rule,
    id: ruleId,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: new Date().toISOString(),
  };
  const existing = board.rules.findIndex((row) => row.id === ruleId);
  if (existing === -1) {
    return [...board.rules, record];
  }
  return board.rules.map((row) => (row.id === ruleId ? record : row));
}

export function hasRequestedGateRun(resolved: ResolvedFire): boolean {
  return (
    resolved.scriptRuns.some((run) => run.phase === 'gate') ||
    resolved.workflowRuns.some((run) => run.phase === 'gate')
  );
}
