import type { Agent, AgentAvatarEmoji, AgentAvatarMode } from '@/entities/agent';
import type { Thread } from '@/entities/thread';

export type MentionKind = 'agent' | 'user';

export interface MentionOption {
  id: string;
  label: string;
  kind: MentionKind;
  handle: string;
  initials: string;
  color: string | null;
  avatar: string | null;
  avatarMode: AgentAvatarMode | null;
  avatarEmoji: AgentAvatarEmoji | null;
}

const MAX_MENTIONS = 8;

export function mentionHandle(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}._-]/gu, '');
  return slug || 'member';
}

export function filterMentions(
  query: string,
  options: MentionOption[] | undefined,
): MentionOption[] {
  const list = options ?? [];
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return list.slice(0, MAX_MENTIONS);
  }
  return list
    .filter(
      (option) => option.handle.includes(needle) || option.label.toLowerCase().includes(needle),
    )
    .slice(0, MAX_MENTIONS);
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'TM';
  }
  if (parts.length === 1) {
    return parts[0]?.slice(0, 2).toUpperCase() ?? 'TM';
  }
  return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
}

export function threadMentionOptions(
  thread: Thread | undefined,
  agents: Agent[] = [],
): MentionOption[] {
  if (!thread) {
    return [];
  }
  return (thread.members ?? []).map((member) => {
    const actor = member.actor;
    const agent =
      actor.kind === 'agent'
        ? agents.find((item) => item.id === (member.agentId ?? actor.id))
        : null;
    return {
      id: actor.id,
      label: actor.displayName,
      kind: actor.kind === 'agent' ? ('agent' as const) : ('user' as const),
      handle: actor.handle ?? mentionHandle(actor.displayName),
      initials: agent?.initials ?? initialsOf(actor.displayName),
      color: actor.color ?? agent?.color ?? null,
      avatar: agent?.avatar ?? actor.avatar,
      avatarMode: agent?.avatarMode ?? null,
      avatarEmoji: agent?.avatarEmoji ?? null,
    };
  });
}
