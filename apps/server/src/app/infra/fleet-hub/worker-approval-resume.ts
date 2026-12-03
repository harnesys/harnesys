import { resumePayloadOf } from '../../application/approvals/decide-approval.use-case.ts';
import type { PlacedRunSessions } from './placed-run-placements.ts';
import type { PlacedAskResume } from './work-executor.compose.ts';

export interface PlacedApprovalResumeCommand {
  approvalId: string;
  runId: string;
  interruptId: string;
  decision: 'approve' | 'approve_once' | 'deny' | 'close';
  extend?: number;
  scope?: 'once' | 'run' | 'always';
  note?: string;
}

export function placedResumeOfApproval(command: PlacedApprovalResumeCommand): PlacedAskResume {
  if (command.decision === 'deny') {
    return {
      action: 'reject',
      askId: command.interruptId,
      ...(command.note === undefined ? {} : { note: command.note }),
    };
  }
  return {
    action: 'respond',
    askId: command.interruptId,
    payload: resumePayloadOf(command.decision, command.extend, command.scope),
  };
}

export async function deliverApprovalResume(input: {
  sessions: PlacedRunSessions;
  command: PlacedApprovalResumeCommand;
  rebuild: (resume: PlacedAskResume) => Promise<void>;
}): Promise<void> {
  const resume = placedResumeOfApproval(input.command);
  const handle = input.sessions.get(input.command.runId);
  if (handle !== undefined) {
    await handle.resumeAsk(resume);
    return;
  }
  await input.rebuild(resume);
}
