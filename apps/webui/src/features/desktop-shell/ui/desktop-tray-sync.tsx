import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { toClientAgentFromPublic } from '@/entities/agent';
import { useOrgStore } from '@/features/switch-org/org-context';
import { type AgentPublic, fetchOrgAgents } from '@/shared/api';
import { watchDeskEvents } from '@/shared/api/events';
import { env } from '@/shared/config/env';
import { studioPath } from '@/shared/config/routes';
import { isAssistantDesktopWindow } from '@/shared/lib/desktop-window';
import { useAssistantChatStore } from '@/widgets/assistant-chat/model/assistant-chat.store';
import { setDesktopAgentMenu, subscribeOpenAgentInMain } from '../model/desktop-shell';

type AgentsByOrg = Record<string, AgentPublic[]>;

export function DesktopTraySync() {
  const { orgs, ready } = useOrgStore();
  const navigate = useNavigate();
  const [agentsByOrg, setAgentsByOrg] = useState<AgentsByOrg>({});
  const enabled = env.isTauri && !isAssistantDesktopWindow();
  const orgList = useMemo(() => orgs.filter((org) => org.role !== 'worker'), [orgs]);

  useEffect(() => {
    if (!enabled || !ready) {
      return;
    }
    let cancelled = false;
    void Promise.all(
      orgList.map(async (org) => {
        try {
          const response = await fetchOrgAgents(org.orgId);
          return { orgId: org.orgId, items: response.items };
        } catch {
          return { orgId: org.orgId, items: [] as AgentPublic[] };
        }
      }),
    ).then((results) => {
      if (cancelled) {
        return;
      }
      setAgentsByOrg((current) => {
        const next: AgentsByOrg = {};
        for (const result of results) {
          next[result.orgId] = mergeAgents(result.items, current[result.orgId] ?? []);
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, ready, orgList]);

  useEffect(() => {
    if (!enabled || !ready || orgList.length === 0) {
      return;
    }
    const cleanups = orgList.map((org) =>
      watchDeskEvents(org.orgId, (event) => {
        if (event.type === 'agent') {
          const agent = event.agent;
          setAgentsByOrg((current) => {
            const list = current[agent.orgId] ?? [];
            const exists = list.some((item) => item.id === agent.id);
            return {
              ...current,
              [agent.orgId]: exists
                ? list.map((item) => (item.id === agent.id ? agent : item))
                : [...list, agent],
            };
          });
          return;
        }
        if (event.type === 'agent-deleted') {
          const deletedId = event.id;
          setAgentsByOrg((current) => {
            const next: AgentsByOrg = {};
            for (const [orgId, list] of Object.entries(current)) {
              next[orgId] = list.filter((item) => item.id !== deletedId);
            }
            return next;
          });
        }
      }),
    );
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [enabled, ready, orgList]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const payload = {
      orgs: orgList.map((org) => ({
        orgId: org.orgId,
        name: org.name,
        agents: [...(agentsByOrg[org.orgId] ?? [])]
          .filter((agent) => agent.status !== 'archived' && agent.parentId === null)
          .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
          .map((agent) => {
            const client = toClientAgentFromPublic(agent);
            return {
              agentId: agent.id,
              name: agent.name,
              role: agent.role,
              color: client.color,
              avatar: client.avatar,
              avatarMode: client.avatarMode,
              avatarEmoji: client.avatarEmoji,
            };
          }),
      })),
    };
    const timer = setTimeout(() => {
      void setDesktopAgentMenu(payload).catch(() => undefined);
    }, 150);
    return () => {
      clearTimeout(timer);
    };
  }, [enabled, orgList, agentsByOrg]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    return () => {
      void setDesktopAgentMenu({ orgs: [] }).catch(() => undefined);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void subscribeOpenAgentInMain((payload) => {
      const store = useAssistantChatStore.getState();
      store.setAgent(payload.agentId);
      if (payload.threadId) {
        store.setThread(payload.agentId, payload.threadId);
      }
      store.show();
      void navigate(studioPath.desk(payload.orgId));
    }).then((cleanup) => {
      if (cancelled) {
        cleanup();
      } else {
        unlisten = cleanup;
      }
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [enabled, navigate]);

  return null;
}

function mergeAgents(fetched: AgentPublic[], current: AgentPublic[]): AgentPublic[] {
  if (current.length === 0) {
    return fetched;
  }
  const currentById = new Map(current.map((agent) => [agent.id, agent]));
  const merged = fetched.map((agent) => {
    const existing = currentById.get(agent.id);
    if (!existing) {
      return agent;
    }
    return existing.updatedAt > agent.updatedAt ? existing : agent;
  });
  const fetchedIds = new Set(fetched.map((agent) => agent.id));
  for (const existing of current) {
    if (!fetchedIds.has(existing.id)) {
      merged.push(existing);
    }
  }
  return merged;
}
