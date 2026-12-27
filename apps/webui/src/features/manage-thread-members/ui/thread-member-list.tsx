import type { ActorKind, ActorPublic, ActorRef, ThreadMemberRole } from '@harnesys/contracts';
import type { ThreadParticipantRef } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { CrownIcon, MoreHorizontalIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { ActorAvatar, ActorPicker, actorKindLabel, actorPickerGroups } from '@/entities/actor';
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

function memberRoleLabel(role: ThreadMemberRole): string {
  return role === 'owner' ? 'Owner' : 'Member';
}

function MemberMeta({
  role,
  kind,
  provider,
}: {
  role?: ThreadMemberRole;
  kind?: ActorKind;
  provider?: string;
}) {
  const label = role ? memberRoleLabel(role) : provider;
  return (
    <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground leading-4">
      {role === 'owner' ? <CrownIcon className="size-2.5 shrink-0 text-primary" /> : null}
      <span className="truncate">
        {label}
        {kind ? ` · ${actorKindLabel(kind)}` : ''}
      </span>
    </span>
  );
}

function ParticipantRow({
  participant,
  onRemove,
}: {
  participant: ThreadParticipantRef;
  onRemove?: () => void;
}) {
  const color = useUserColor(participant.provider === 'app' ? participant.providerUserId : null);
  return (
    <li className="flex min-w-0 items-center gap-2.5 px-2.5 py-2">
      <UserAvatar
        name={participant.displayName}
        seed={participant.providerUserId}
        color={color}
        size="sm"
        title={`${participant.displayName} · ${participant.provider}`}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-xs leading-5">{participant.displayName}</span>
        <MemberMeta provider={participant.provider} />
      </div>
      {onRemove ? (
        <Button
          type="button"
          variant="destructive"
          size="icon-xs"
          aria-label={`Remove ${participant.displayName}`}
          title={`Remove ${participant.displayName}`}
          onClick={onRemove}
        >
          <Trash2Icon />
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
  const chatHasUser = members.some((member) => member.actor.kind === 'user');
  const chatHasAgent = members.some((member) => member.actor.kind === 'agent');
  const addable =
    thread.kind === 'chat'
      ? available.filter((actor) => (actor.kind === 'user' ? !chatHasUser : !chatHasAgent))
      : available;
  const changeRole = (actorId: string, role: ThreadMemberRole) =>
    void mutateThread(() => updateThreadMember(thread.id, actorId, role));
  return (
    <div className="flex flex-col gap-2" data-testid="thread-member-list">
      {members.length > 0 || participants.length > 0 ? (
        <ul className="flex max-h-56 flex-col divide-y divide-border/40 overflow-y-auto rounded-lg border border-border/50 bg-card/40">
          {members.map((member) => {
            const isMine = member.actor.id === viewerActorId;
            return (
              <li
                key={member.actor.id}
                className="flex min-w-0 items-center gap-2.5 px-2.5 py-2"
                data-testid={`thread-member-${member.actor.id}`}
              >
                <ActorAvatar actor={member.actor} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium text-xs leading-5">
                      {member.actor.displayName}
                    </span>
                    {isMine ? (
                      <span className="shrink-0 text-[11px] text-muted-foreground leading-4">
                        You
                      </span>
                    ) : null}
                    {isMine && member.mutedAt ? <RowChip tone="neutral">Muted</RowChip> : null}
                  </span>
                  <MemberMeta role={member.role} kind={member.actor.kind} />
                </div>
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
                  ? () =>
                      void mutateThread(() => removeThreadParticipant(thread.id, participant.id))
                  : undefined
              }
            />
          ))}
        </ul>
      ) : null}
      {thread.kind === 'direct' ? (
        <p className="text-[11px] text-muted-foreground leading-4">
          Direct messages keep their two people; membership cannot change.
        </p>
      ) : null}
      {thread.kind === 'chat' ? (
        <p className="text-[11px] text-muted-foreground leading-4">
          A chat thread holds one person and one agent; create a group thread to add more.
        </p>
      ) : null}
      {canChangeMembers ? (
        <AddMemberMenu
          actors={addable}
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
            className="text-muted-foreground"
            aria-label={`Manage ${actor.displayName}`}
            title={`Manage ${actor.displayName}`}
          />
        }
      >
        <MoreHorizontalIcon className="size-3.5" />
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
  actors,
  onAdd,
}: {
  actors: ActorPublic[];
  onAdd: (actorId: string) => void;
}) {
  if (actors.length === 0) {
    return null;
  }
  return (
    <ActorPicker
      groups={actorPickerGroups(actors)}
      placeholder="Add member"
      placeholderIcon={PlusIcon}
      searchPlaceholder="Search people and agents"
      emptyText="No one matches the search"
      testId="thread-member-add"
      triggerClassName="h-8 min-h-0 border-dashed bg-transparent py-0 text-xs text-muted-foreground hover:bg-muted/30 hover:text-foreground"
      onSelect={(entry) => {
        if (entry.kind === 'actor') {
          onAdd(entry.actor.id);
        }
      }}
    />
  );
}
