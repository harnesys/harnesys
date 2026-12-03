import type { ActorPublic, ActorRef, ThreadMemberRole } from '@harnesys/contracts';
import type { ThreadParticipantRef } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { CrownIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { ActorAvatar, ActorKindBadge } from '@/entities/actor';
import type { Thread } from '@/entities/thread';
import {
  addThreadMember,
  myActorQuery,
  orgActorsQuery,
  removeThreadMember,
  removeThreadParticipant,
  updateThreadMember,
} from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { useUserColor } from '@/shared/api/members';
import { currentUserQuery } from '@/shared/api/sessions';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { mutateThread } from '../model/thread-members-mutation';

function ParticipantRow({
  participant,
  onRemove,
}: {
  participant: ThreadParticipantRef;
  onRemove?: () => void;
}) {
  const color = useUserColor(participant.provider === 'app' ? participant.providerUserId : null);
  return (
    <li className="flex min-w-0 items-center gap-2 px-1.5 py-1">
      <UserAvatar
        name={participant.displayName}
        seed={participant.providerUserId}
        color={color}
        size="sm"
        title={`${participant.displayName} · ${participant.provider}`}
      />
      <span className="min-w-0 flex-1 truncate text-xs">{participant.displayName}</span>
      <RowChip tone="neutral">{participant.provider}</RowChip>
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove ${participant.displayName}`}
          title={`Remove ${participant.displayName}`}
          onClick={onRemove}
        >
          <Trash2Icon className="size-3" />
        </Button>
      ) : null}
    </li>
  );
}

export function ThreadMemberList({ thread }: { thread: Thread }) {
  const orgId = getActiveOrgId() ?? '';
  const actorsQuery = useQuery({ ...orgActorsQuery(orgId), enabled: Boolean(orgId) });
  const me = useQuery(currentUserQuery());
  const myActor = useQuery(myActorQuery(orgId));
  const members = thread.members ?? [];
  const participants = thread.participants ?? [];
  const memberIds = new Set(members.map((member) => member.actor.id));
  const viewerActorId = myActor.data?.id ?? null;
  const viewerMember = members.find((member) => member.actor.id === viewerActorId) ?? null;
  const isOwner = viewerMember?.role === 'owner';
  const canManage = isOwner || me.data?.capabilities.includes('member.manage') === true;
  const canChangeMembers = canManage && thread.kind !== 'direct';
  const available = (actorsQuery.data?.items ?? []).filter(
    (actor) => actor.status === 'active' && !memberIds.has(actor.id),
  );
  const people = thread.kind === 'chat' ? [] : available.filter((actor) => actor.kind === 'user');
  const agents = available.filter((actor) => actor.kind === 'agent');
  const changeRole = (actorId: string, role: ThreadMemberRole) =>
    void mutateThread(() => updateThreadMember(thread.id, actorId, role));
  return (
    <div className="flex flex-col gap-1.5" data-testid="thread-member-list">
      <ul className="flex max-h-48 flex-col overflow-y-auto rounded-md border border-border/50">
        {members.map((member) => {
          const isMine = member.actor.id === viewerActorId;
          return (
            <li
              key={member.actor.id}
              className="flex min-w-0 items-center gap-2 border-border/40 border-b px-1.5 py-1 last:border-b-0"
              data-testid={`thread-member-${member.actor.id}`}
            >
              <ActorAvatar actor={member.actor} size="sm" />
              <span className="min-w-0 flex-1 truncate text-xs">
                {member.actor.displayName}
                {isMine ? ' (you)' : ''}
              </span>
              <ActorKindBadge kind={member.actor.kind} />
              {member.role === 'owner' ? (
                <RowChip tone="accent">
                  <CrownIcon className="size-2.5" /> Owner
                </RowChip>
              ) : null}
              {isMine && member.mutedAt ? <RowChip tone="neutral">Muted</RowChip> : null}
              {canChangeMembers ? (
                <MemberActions
                  actor={member.actor}
                  role={member.role}
                  isMine={isMine}
                  onChangeRole={(role) => changeRole(member.actor.id, role)}
                  onRemove={() =>
                    void mutateThread(() => removeThreadMember(thread.id, member.actor.id))
                  }
                />
              ) : null}
            </li>
          );
        })}
        {participants.map((participant) => (
          <ParticipantRow
            key={participant.id}
            participant={participant}
            onRemove={
              canChangeMembers
                ? () => void mutateThread(() => removeThreadParticipant(thread.id, participant.id))
                : undefined
            }
          />
        ))}
      </ul>
      {thread.kind === 'direct' ? (
        <p className="text-[11px] text-muted-foreground">
          Direct messages keep their two people; membership cannot change.
        </p>
      ) : null}
      {canChangeMembers ? (
        <AddMemberMenu
          people={people}
          agents={agents}
          onAdd={(actorId) => void mutateThread(() => addThreadMember(thread.id, actorId))}
        />
      ) : null}
    </div>
  );
}

function MemberActions({
  actor,
  role,
  isMine,
  onChangeRole,
  onRemove,
}: {
  actor: ActorRef;
  role: ThreadMemberRole;
  isMine: boolean;
  onChangeRole: (role: ThreadMemberRole) => void;
  onRemove: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Manage ${actor.displayName}`}
            title={`Manage ${actor.displayName}`}
          />
        }
      >
        <span aria-hidden>•••</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Role</DropdownMenuLabel>
          <DropdownMenuItem disabled={role === 'owner'} onClick={() => onChangeRole('owner')}>
            <CrownIcon className="size-3" /> Owner
          </DropdownMenuItem>
          <DropdownMenuItem disabled={role === 'member'} onClick={() => onChangeRole('member')}>
            Member
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {isMine ? null : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onRemove}>
              <Trash2Icon className="size-3" /> Remove
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AddMemberMenu({
  people,
  agents,
  onAdd,
}: {
  people: ActorPublic[];
  agents: ActorPublic[];
  onAdd: (actorId: string) => void;
}) {
  if (people.length === 0 && agents.length === 0) {
    return null;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 w-full justify-start gap-1.5 text-xs"
            data-testid="thread-member-add"
          />
        }
      >
        <PlusIcon className="size-3.5" /> Add member
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 min-w-44 overflow-y-auto">
        {people.length > 0 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>People</DropdownMenuLabel>
            {people.map((actor) => (
              <DropdownMenuItem key={actor.id} onClick={() => onAdd(actor.id)}>
                <ActorAvatar actor={actor} size="xs" />
                <span className="truncate">{actor.displayName}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ) : null}
        {agents.length > 0 ? (
          <DropdownMenuGroup>
            {people.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>Agents</DropdownMenuLabel>
            {agents.map((actor) => (
              <DropdownMenuItem key={actor.id} onClick={() => onAdd(actor.id)}>
                <ActorAvatar actor={actor} size="xs" />
                <span className="truncate">{actor.displayName}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
