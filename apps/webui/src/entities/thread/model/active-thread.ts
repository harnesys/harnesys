import { ACTIVE_THREAD_STORAGE_PREFIX } from '@/shared/config/constants';

function activeThreadKey(agentId: string | null): string {
  return `${ACTIVE_THREAD_STORAGE_PREFIX}${agentId ?? 'shared'}`;
}

export function getActiveThreadId(agentId: string | null): string | null {
  try {
    return localStorage.getItem(activeThreadKey(agentId));
  } catch {
    return null;
  }
}

export function setActiveThreadId(agentId: string | null, threadId: string): void {
  try {
    localStorage.setItem(activeThreadKey(agentId), threadId);
  } catch {}
}

export function clearActiveThreadId(agentId: string | null): void {
  try {
    localStorage.removeItem(activeThreadKey(agentId));
  } catch {}
}
