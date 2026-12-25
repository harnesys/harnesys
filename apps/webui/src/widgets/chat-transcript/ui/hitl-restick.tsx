import type { SessionEvent } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';
import { approvalsQuery, pendingAgentChangeOf } from '@/entities/approval';
import { useSessionStore } from '@/entities/session';
import { delegatedApprovalsOf, pendingHitl } from '@/features/send-message';
import { useOrgId } from '@/shared/config/location';
import { useMessageScroller, useMessageScrollerScrollable } from '@/shared/ui/message-scroller';

const EMPTY_EVENTS: SessionEvent[] = [];

export function useHitlPromptKey(threadId: string, active: boolean): string | null {
  const pending = useSessionStore((state) => pendingHitl(state.events[threadId] ?? EMPTY_EVENTS));
  const orgId = useOrgId() ?? '';
  const approvals = useQuery(approvalsQuery(orgId)).data?.items;
  if (!active) {
    return null;
  }
  const pendingChange = pendingAgentChangeOf(approvals, threadId);
  if (pendingChange !== null) {
    return `approval:${pendingChange.id}`;
  }
  if (pending !== null) {
    return `ask:${pending.askId}`;
  }
  const delegated = delegatedApprovalsOf(approvals ?? [], threadId);
  if (delegated.length > 0) {
    return `delegated:${delegated.map((approval) => approval.id).join(',')}`;
  }
  return null;
}

export function HitlRestick({ hitlKey }: { hitlKey: string | null }) {
  const { scrollToEnd } = useMessageScroller();
  const { end } = useMessageScrollerScrollable();
  const previousKey = useRef(hitlKey);
  const wasAtBottom = useRef(!end);
  useLayoutEffect(() => {
    const hadPrompt = previousKey.current !== null;
    const promptChanged = hadPrompt && previousKey.current !== hitlKey;
    if (promptChanged && wasAtBottom.current) {
      scrollToEnd({ behavior: 'auto' });
    }
    if (hitlKey !== null) {
      wasAtBottom.current = !end;
    }
    previousKey.current = hitlKey;
  }, [hitlKey, end, scrollToEnd]);
  return null;
}
