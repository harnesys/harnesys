import type { ActorRef } from '@harnesys/contracts';
import { AtSignIcon } from 'lucide-react';
import type { ComponentProps, ComponentType, ReactNode } from 'react';
import type { Components } from 'react-markdown';
import { AgentAvatar, AgentRecordAvatar, initialsFromName, useAgentStore } from '@/entities/agent';
import { type Thread, useThreadStore } from '@/entities/thread';
import { useFileLinkComponents } from '@/features/ide';
import { useUserColor } from '@/shared/api/members';
import { parseEntityHref } from '@/shared/lib/entity-ref-link';
import { markMentions, mentionHandle, mentionSlugOf } from '@/shared/lib/markdown-mentions';
import { cn } from '@/shared/lib/utils';
import { EntityChip } from '@/shared/ui/entity-chip';
import { Markdown } from '@/shared/ui/markdown';
import { UserAvatar } from '@/shared/ui/user-avatar';

interface MentionMember {
  handle: string;
  name: string;
  actor?: ActorRef;
  agentId?: string;
  userId?: string;
  seed?: string;
}

function membersOf(thread: Thread | undefined): MentionMember[] {
  if (!thread) {
    return [];
  }
  const members = (thread.members ?? []).map((member) => ({
    handle: member.actor.handle ?? mentionHandle(member.actor.displayName),
    name: member.actor.displayName,
    actor: member.actor,
    agentId: member.agentId ?? undefined,
    seed: member.actor.id,
  }));
  const participants = (thread.participants ?? []).map((participant) => ({
    handle: mentionHandle(participant.username ?? participant.displayName),
    name: participant.displayName,
    userId: participant.provider === 'app' ? participant.providerUserId : undefined,
    seed: participant.providerUserId,
  }));
  return [...members, ...participants];
}

type AnchorProps = ComponentProps<'a'> & { node?: unknown };

export function useThreadMarkdownComponents(threadId?: string): Components {
  const fileLink = useFileLinkComponents();
  const thread = useThreadStore((state) => (threadId ? state.byId(threadId) : undefined));
  const agents = useAgentStore((state) => state.items);
  const FileLinkAnchor = fileLink.a as ComponentType<AnchorProps> | undefined;
  const members = membersOf(thread);
  return {
    a: (props) => {
      const entity = parseEntityHref(props.href);
      if (entity) {
        return (
          <EntityChip
            kind={entity.kind}
            label={entityLabel(props.children)}
            title={`${entity.kind} id: ${entity.id}`}
          />
        );
      }
      const slug = mentionSlugOf(props.href);
      if (!slug) {
        return FileLinkAnchor ? (
          <FileLinkAnchor {...props} />
        ) : (
          <a href={props.href}>{props.children}</a>
        );
      }
      const member = members.find((item) => item.handle === slug);
      if (member?.actor?.kind === 'agent') {
        const agent = agents.find((item) => item.id === (member.agentId ?? member.actor?.id ?? ''));
        return (
          <MentionBadge
            label={member.name}
            avatar={
              agent ? (
                <AgentRecordAvatar agent={agent} size="xs" className="size-3.5 text-[7px]" />
              ) : (
                <AgentAvatar
                  initials={initialsFromName(member.name)}
                  color={member.actor.color}
                  size="xs"
                  title={member.name}
                  className="size-3.5 text-[7px]"
                />
              )
            }
          />
        );
      }
      if (member?.actor) {
        return (
          <MentionBadge
            label={member.name}
            avatar={
              <UserAvatar
                name={member.name}
                seed={member.actor.id}
                src={member.actor.avatar}
                color={member.actor.color}
                size="xs"
                className="size-3.5 text-[7px]"
              />
            }
          />
        );
      }
      if (member) {
        return <MentionBadge label={member.name} avatar={<MentionUserAvatar member={member} />} />;
      }
      return <MentionBadge label={slug} />;
    },
  };
}

export function ThreadMarkdown({
  text,
  threadId,
  streaming,
}: {
  text: string;
  threadId?: string;
  streaming?: boolean;
}) {
  const components = useThreadMarkdownComponents(threadId);
  return (
    <Markdown
      text={threadId ? markMentions(text) : text}
      streaming={streaming}
      components={components}
    />
  );
}

function entityLabel(children: ReactNode): string {
  if (Array.isArray(children)) {
    return children.map((child) => String(child)).join('');
  }
  return children === undefined || children === null ? '' : String(children);
}

function MentionUserAvatar({ member }: { member: MentionMember }) {
  const color = useUserColor(member.userId);
  return (
    <UserAvatar
      name={member.name}
      seed={member.seed}
      color={color}
      size="xs"
      className="size-3.5 text-[7px]"
    />
  );
}

export function MentionBadge({
  label,
  avatar,
  className,
}: {
  label: string;
  avatar?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-secondary px-1 py-px align-baseline font-medium text-[0.85em] text-secondary-foreground leading-tight',
        className,
      )}
    >
      {avatar ?? <AtSignIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
      <span className="truncate">{label}</span>
    </span>
  );
}
