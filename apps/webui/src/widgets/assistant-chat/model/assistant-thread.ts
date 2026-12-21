import { openNewThread } from '@/features/switch-thread';

const pendingThreads = new Map<string, Promise<string | null>>();

export function ensureAssistantThread(agentId: string, orgId: string): Promise<string | null> {
  const key = `${orgId}:${agentId}`;
  const existing = pendingThreads.get(key);
  if (existing) {
    return existing;
  }
  const created = openNewThread(agentId, orgId).finally(() => {
    pendingThreads.delete(key);
  });
  pendingThreads.set(key, created);
  return created;
}
