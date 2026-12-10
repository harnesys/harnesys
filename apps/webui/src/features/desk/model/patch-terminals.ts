import type { TerminalSessionRecord, TerminalWatchEvent } from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { deskTerminalsQueryKey } from './desk-queries';

export function applyTerminalEvent(
  queryClient: QueryClient,
  orgId: string,
  event: TerminalWatchEvent,
): void {
  queryClient.setQueryData<TerminalSessionRecord[]>(deskTerminalsQueryKey(orgId), (data) => {
    if (data === undefined) {
      return data;
    }
    if (event.type === 'removed') {
      return data.filter((session) => session.id !== event.sessionId);
    }
    const session = event.session;
    return data.some((item) => item.id === session.id)
      ? data.map((item) => (item.id === session.id ? session : item))
      : [...data, session];
  });
}
