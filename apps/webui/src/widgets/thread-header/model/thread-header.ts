import { issueCode } from '@harnesys/studio-shared';
import type { AgentStatus } from '@/entities/agent';
import type { Thread } from '@/entities/thread';
import type { RunPhase } from '@/features/send-message';
import { relativeTimeText } from '@/shared/lib/relative-time';

export interface ThreadHeaderStatus {
  label: string;
  className: string;
}

export function threadHeaderStatus({
  phase,
  waiting,
  hasError,
}: {
  phase: RunPhase;
  waiting: boolean;
  hasError: boolean;
}): ThreadHeaderStatus {
  if (waiting || phase === 'parked') {
    return {
      label: 'Waiting',
      className: 'border-status-warn/30 bg-status-warn/10 text-status-warn',
    };
  }
  if (phase === 'live') {
    return {
      label: 'Running',
      className: 'border-live/30 bg-live/10 text-live',
    };
  }
  if (phase === 'queued') {
    return {
      label: 'Queued',
      className: 'border-border bg-muted text-muted-foreground',
    };
  }
  if (hasError) {
    return {
      label: 'Error',
      className: 'border-destructive/30 bg-destructive/10 text-destructive',
    };
  }
  return { label: 'Idle', className: 'text-muted-foreground' };
}

export function threadHeaderAvatarStatus({
  phase,
  waiting,
  hasError,
}: {
  phase: RunPhase;
  waiting: boolean;
  hasError: boolean;
}): AgentStatus {
  if (waiting || phase === 'parked') {
    return 'waiting';
  }
  if (phase === 'live') {
    return 'running';
  }
  if (phase === 'queued') {
    return 'waiting';
  }
  if (hasError) {
    return 'error';
  }
  return 'idle';
}

export function threadHeaderSubtitle({
  thread,
  agentName,
  entries,
  now,
}: {
  thread: Thread;
  agentName: string | null;
  entries: number;
  now?: number;
}): string {
  const parts: string[] = [];
  if (thread.issueId) {
    parts.push(issueCode(thread.issueId));
  }
  if (thread.kind === 'group') {
    const members = thread.members.length;
    parts.push(`${members} ${members === 1 ? 'member' : 'members'}`);
  } else if (agentName) {
    parts.push(agentName);
  } else if (thread.kind === 'direct') {
    parts.push('Direct message');
  } else if (thread.kind === 'chat') {
    parts.push('Chat');
  } else if (thread.kind === 'issue') {
    parts.push('Issue thread');
  } else if (thread.kind === 'workflow') {
    parts.push('Workflow step');
  }
  parts.push(`${entries} ${entries === 1 ? 'entry' : 'entries'}`);
  parts.push(`Updated ${relativeTimeText(thread.updatedAt, now)}`);
  return parts.join(' · ');
}
