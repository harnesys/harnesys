import type { OrgNodeIdentity } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { PlacedAskResume } from './work-executor.compose.ts';

export interface PlacedResumeAskCommand {
  runId: string;
  askId: string;
  action: 'respond' | 'reject';
  payload?: unknown;
  note?: string;
  clientEventId?: string;
  threadId?: string;
  relayLastSeq?: number;
  leaseEpoch?: number;
}

export interface ResumeAskContext {
  identity: OrgNodeIdentity;
  sendFrame: (payload: string) => void;
  persistEvents?: (runId: string, leaseEpoch: number, events: SessionEvent[]) => void;
}

export function toPlacedResume(command: {
  askId: string;
  action: 'respond' | 'reject';
  payload?: unknown;
  note?: string;
  clientEventId?: string;
}): PlacedAskResume {
  return command.action === 'reject'
    ? {
        action: 'reject',
        askId: command.askId,
        note: command.note,
        clientEventId: command.clientEventId,
      }
    : {
        action: 'respond',
        askId: command.askId,
        payload: command.payload,
        clientEventId: command.clientEventId,
      };
}
