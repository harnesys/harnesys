import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import type { Thread } from '@/entities/thread';

export function useActorDepartments(): Map<string, string[]> {
  const agents = useAgentStore(useShallow((state) => state.items));
  const departments = useDepartmentStore(useShallow((state) => state.items));
  const map = new Map<string, string[]>();
  const add = (actorId: string, departmentId: string) => {
    const current = map.get(actorId) ?? [];
    if (!current.includes(departmentId)) {
      current.push(departmentId);
    }
    map.set(actorId, current);
  };
  for (const department of departments) {
    for (const member of department.members) {
      add(member.actor.id, department.id);
    }
  }
  for (const agent of agents) {
    if (agent.departmentId) {
      add(agent.id, agent.departmentId);
    }
  }
  return map;
}

export function threadDepartments(
  thread: Thread,
  actorDepartments: Map<string, string[]>,
): string[] {
  const ids = new Set<string>();
  const collect = (actorId: string) => {
    for (const departmentId of actorDepartments.get(actorId) ?? []) {
      ids.add(departmentId);
    }
  };
  for (const member of thread.members) {
    collect(member.actor.id);
  }
  if (thread.agentId) {
    collect(thread.agentId);
  }
  return [...ids];
}
