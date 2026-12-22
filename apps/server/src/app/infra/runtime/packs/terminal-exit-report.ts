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
  readOutput?: (jobId: string) => string | undefined;
}

const TITLE_MAX = 120;
const OUTPUT_TAIL_MAX = 2000;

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
        const agents = agentMembersOf(roster);
        const agentId =
          agents.find((member) => member.agentId === record.agentId)?.agentId ??
          agents.at(0)?.agentId;
        if (agentId === undefined) {
          deps.logger?.warn(
            { orgId, threadId, jobId: record.id },
            'terminal exit report skipped: thread has no agent member',
          );
          return;
        }
        await executor.enqueueThreadMessage(orgId, {
          threadId,
          text: exitReportText(record, deps.readOutput?.(record.id)),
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

export function exitReportText(record: ProcessJobRecord, output?: string): string {
  const title = record.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
  const code = record.exitCode === null ? 'a signal' : `exit code ${record.exitCode}`;
  const file = record.outputFile === undefined ? '' : ` Output file: ${record.outputFile}.`;
  const head = `Background job "${title}" (${record.id}) exited with ${code}.${file}`;
  if (output === undefined || output === '') {
    return head;
  }
  const omitted = Math.max(0, output.length - OUTPUT_TAIL_MAX);
  const tail = `\nOutput tail:\n${omitted > 0 ? `… ${omitted} earlier chars omitted …\n` : ''}${output.slice(-OUTPUT_TAIL_MAX)}`;
  return `${head}${tail}`;
}
