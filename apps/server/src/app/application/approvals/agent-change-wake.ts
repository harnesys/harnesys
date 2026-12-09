import type { Logger } from '@harnesys/brix';
import type { ApprovalOption } from '@harnesys/contracts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';

export async function wakeRequestingThread(input: {
  orgId: string;
  row: ApprovalRecord;
  decision: ApprovalOption;
  executor: Pick<LocalExecutorPort, 'enqueueThreadMessage'>;
  logger: Logger;
}): Promise<void> {
  const { orgId, row, decision, executor, logger } = input;
  const threadId = row.threadId;
  if (threadId === null) {
    return;
  }
  const changeId = row.context.change?.changeId ?? row.interruptId;
  const agentId = row.context.change?.requestedBy.agentId ?? row.agentId;
  const denying = decision === 'deny' || decision === 'block_path';
  const text = denying
    ? `Denied your capability change ${changeId}. Nothing was applied; continue without those capabilities.`
    : `Approved your capability change ${changeId}. It is applied and takes effect from the next run; continue the task.`;
  try {
    await executor.enqueueThreadMessage(orgId, {
      threadId,
      text,
      targetAgentIds: [agentId],
      origin: 'approval',
      clientEventId: `approval-decision:${row.id}`,
      threadScoped: true,
    });
  } catch (error) {
    logger.warn(
      { err: error, orgId, approvalId: row.id, threadId },
      'approval decision wake failed',
    );
  }
}
