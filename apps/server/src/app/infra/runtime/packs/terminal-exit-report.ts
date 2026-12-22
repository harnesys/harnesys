import type { Logger } from '@harnesys/brix';
import { BACKGROUND_AGENT_ORIGIN } from '@harnesys/studio-shared';
import type { ProcessJobRecord } from 'harnesys';
import { loadThreadRoster } from '../../../application/threads/thread-roster.helpers.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { agentMembersOf } from '../../../domain/thread/thread-roster.ts';
import type { PendingThreadReports } from '../pending-thread-reports.ts';

export interface TerminalExitReportDeps {
  orgId: string;
  executor?: LocalExecutorPort;
  threadMembers?: ThreadMemberRepositoryPort;
  actors?: ActorDirectoryPort;
  pendingReports?: PendingThreadReports;
  logger?: Logger;
}

const TITLE_MAX = 120;

export function terminalExitReportOf(
  deps: TerminalExitReportDeps,
): ((record: ProcessJobRecord) => void) | undefined {
  const { executor, threadMembers, actors } = deps;
  if (executor === undefined || threadMembers === undefined || actors === undefined) {
    return undefined;
  }
  return (record) => {
    const threadId = record.threadId;
    if (threadId === undefined || record.status !== 'exited') {
      return;
    }
    const orgId = record.orgId ?? deps.orgId;
    const report = loadThreadRoster({ members: threadMembers, actors }, orgId, threadId)
      .then(async (roster) => {
        const agentId = agentMembersOf(roster).at(0)?.agentId;
        if (agentId === undefined) {
          deps.logger?.warn(
            { orgId, threadId, jobId: record.id },
            'terminal exit report skipped: thread has no agent member',
          );
          return;
        }
        await executor.enqueueThreadMessage(orgId, {
          threadId,
          text: exitReportText(record),
          origin: BACKGROUND_AGENT_ORIGIN,
          targetAgentIds: [agentId],
          clientEventId: `terminal-exit:${record.id}`,
        });
        await executor.drainMessageQueue(orgId, threadId);
      })
      .catch((error: unknown) => {
        deps.logger?.warn(
          {
            orgId,
            threadId,
            jobId: record.id,
            error: error instanceof Error ? error.message : String(error),
          },
          'terminal exit report failed',
        );
      });
    deps.pendingReports?.track(threadId, report);
    void report;
  };
}

function exitReportText(record: ProcessJobRecord): string {
  const title = record.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
  const code = record.exitCode === null ? 'a signal' : `exit code ${record.exitCode}`;
  return `Background terminal session "${title}" (${record.id}) exited with ${code}. Read its output with terminal_read(session: "${record.id}").`;
}
