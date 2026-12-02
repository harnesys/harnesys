import { ISSUE_WAKE_PREFIX, parseIssueWakeKey, type SignalStorePort } from 'harnesys';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { isActiveIssueExecutionState } from '../../domain/issue/issue-execution.ts';

export interface AwaitSignalResolver {
  prefix: string;
  isSettled(orgId: string, wakeKey: string): boolean | Promise<boolean>;
}

export interface AwaitSignalDeps {
  issueExecutions?: IssueExecutionPort;
  signals?: SignalStorePort;
}

export type AwaitSignalCheck = (wakeKey: string) => boolean | Promise<boolean>;

export type AwaitGuard = (wakeKey: string) => string | null | Promise<string | null>;

/**
 * Extension point for state-derived signal kinds. A new trigger type registers
 * one resolver (prefix + settled check) here; free-form keys fall through to the
 * signals store without any registration.
 */
export function createAwaitSignalCheck(orgId: string, deps: AwaitSignalDeps): AwaitSignalCheck {
  const resolvers = buildResolvers(deps);
  return async (wakeKey: string): Promise<boolean> => {
    for (const resolver of resolvers) {
      if (wakeKey.startsWith(resolver.prefix)) {
        return resolver.isSettled(orgId, wakeKey);
      }
    }
    return deps.signals === undefined ? false : deps.signals.isFired(orgId, wakeKey);
  };
}

function buildResolvers(deps: AwaitSignalDeps): AwaitSignalResolver[] {
  const out: AwaitSignalResolver[] = [];
  if (deps.issueExecutions !== undefined) {
    out.push(createIssueAwaitResolver(deps.issueExecutions));
  }
  return out;
}

function createIssueAwaitResolver(executions: IssueExecutionPort): AwaitSignalResolver {
  return {
    prefix: ISSUE_WAKE_PREFIX,
    async isSettled(orgId: string, wakeKey: string): Promise<boolean> {
      const issueId = parseIssueWakeKey(wakeKey);
      if (issueId === null) {
        return false;
      }
      const latest = await executions.findLatestByIssue(orgId, issueId);
      return latest !== null && !isActiveIssueExecutionState(latest.state);
    },
  };
}

export function createSelfAwaitGuard(
  orgId: string,
  executions: IssueExecutionPort,
  runId: string,
): AwaitGuard {
  return async (wakeKey: string): Promise<string | null> => {
    const issueId = parseIssueWakeKey(wakeKey);
    if (issueId === null) {
      return null;
    }
    const own = await executions.findByRunId(orgId, runId);
    if (own === null || own.issueId !== issueId || !isActiveIssueExecutionState(own.state)) {
      return null;
    }
    return (
      `wait cannot park on issue ${issueId}: this run is that issue's active execution, so the ` +
      'execution settles only when this run ends. Finish the turn instead — the card settlement ' +
      'wakes a new run through its rules, and a platform:issues:execution-settled subscription can report it.'
    );
  };
}
