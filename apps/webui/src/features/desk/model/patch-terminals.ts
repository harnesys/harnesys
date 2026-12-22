import type { TerminalSessionRecord, TerminalWatchEvent } from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { deskTerminalsQueryKey } from './desk-queries';

function isArchivedTerminal(session: TerminalSessionRecord): boolean {
  return (
    ((session as TerminalSessionRecord & { archivedAt?: string | null }).archivedAt ?? null) !==
    null
  );
}

function patchTerminalList(
  queryClient: QueryClient,
  key: readonly unknown[],
  event: TerminalWatchEvent,
  includeArchived: boolean,
): void {
  queryClient.setQueryData<TerminalSessionRecord[]>(key, (data) => {
    if (data === undefined) {
      return data;
    }
    if (event.type === 'removed') {
      return data.filter((session) => session.id !== event.sessionId);
    }
    const session = event.session;
    const archived = isArchivedTerminal(session);
    const present = data.some((item) => item.id === session.id);
    if (archived !== includeArchived) {
      return present ? data.filter((item) => item.id !== session.id) : data;
    }
    return present
      ? data.map((item) => (item.id === session.id ? session : item))
      : [...data, session];
  });
}

export function applyTerminalEvent(
  queryClient: QueryClient,
  orgId: string,
  event: TerminalWatchEvent,
): void {
  patchTerminalList(queryClient, deskTerminalsQueryKey(orgId), event, false);
  patchTerminalList(queryClient, deskTerminalsQueryKey(orgId, true), event, true);
}
