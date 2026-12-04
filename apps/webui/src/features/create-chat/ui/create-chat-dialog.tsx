import type { ActorPublic } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActorAvatar, ActorKindBadge } from '@/entities/actor';
import { openActorChat, openGroupThread, openNewThread } from '@/features/switch-thread';
import { myActorQuery, orgActorsQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { cn } from '@/shared/lib/utils';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';

export function CreateChatDialog({ onResolve }: DialogComponentProps<string | null>) {
  const orgId = getActiveOrgId();
  const actors = useQuery({ ...orgActorsQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const me = useQuery({ ...myActorQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const [selected, setSelected] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [pending, setPending] = useState(false);
  const candidates = (actors.data?.items ?? []).filter(
    (actor) => actor.status === 'active' && actor.id !== me.data?.id,
  );
  const people = candidates.filter((actor) => actor.kind === 'user');
  const agents = candidates.filter((actor) => actor.kind === 'agent');
  const selectedActors = candidates.filter((actor) => selected.includes(actor.id));
  const direct = selectedActors.length === 1 ? (selectedActors[0] ?? null) : null;
  const isGroup = selectedActors.length > 1;
  const canCreate = selectedActors.length > 0 && !pending;
  let submitLabel = 'Start chat';
  if (isGroup) {
    submitLabel = 'Create group';
  } else if (direct?.kind === 'agent') {
    submitLabel = 'Open chat';
  }

  function toggle(actor: ActorPublic): void {
    setSelected((current) =>
      current.includes(actor.id)
        ? current.filter((item) => item !== actor.id)
        : [...current, actor.id],
    );
  }

  async function createNewAgentChat(): Promise<void> {
    if (direct?.kind !== 'agent' || !direct.agentId || !orgId) {
      return;
    }
    setPending(true);
    try {
      onResolve?.(await openNewThread(direct.agentId, orgId));
    } catch (error) {
      setPending(false);
      toast.add({
        title: 'Could not start chat',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    }
  }

  async function create(): Promise<void> {
    if (!direct && !isGroup) {
      return;
    }
    setPending(true);
    try {
      if (direct) {
        const thread = await openActorChat(direct.id);
        onResolve?.(thread?.id ?? null);
        return;
      }
      const threadId = await openGroupThread({
        memberActorIds: selectedActors.map((actor) => actor.id),
        ...(groupTitle.trim() ? { title: groupTitle.trim() } : {}),
      });
      onResolve?.(threadId);
    } catch (error) {
      setPending(false);
      toast.add({
        title: 'Could not start chat',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    }
  }

  return (
    <DialogContent layoutKey="create-chat">
      <DialogHeader>
        <DialogTitle>New chat</DialogTitle>
        <DialogDescription>
          Pick one person for a private direct message, several people or agents for a group, or one
          agent to reopen your latest chat with it.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <ActorGroup label="People" actors={people} selected={selected} onToggle={toggle} />
        <ActorGroup label="Agents" actors={agents} selected={selected} onToggle={toggle} />
        {isGroup ? (
          <div className="space-y-1">
            <label htmlFor="chat-group-title" className="font-medium text-muted-foreground text-xs">
              Group name
            </label>
            <Input
              id="chat-group-title"
              type="text"
              value={groupTitle}
              maxLength={120}
              placeholder="New chat"
              onChange={(event) => setGroupTitle(event.target.value)}
            />
          </div>
        ) : null}
        {direct?.kind === 'user' ? (
          <p className="text-muted-foreground text-xs">
            Direct messages are private to the two of you.
          </p>
        ) : null}
        {direct?.kind === 'agent' ? (
          <p className="text-muted-foreground text-xs">
            Opens your latest chat with {direct.displayName}. To start a fresh one, use Start new
            chat.
          </p>
        ) : null}
        {isGroup ? (
          <p className="text-muted-foreground text-xs">
            Groups are shared with the org by default. The owner can make the group private later.
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        {direct?.kind === 'agent' ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            data-testid="create-chat-new"
            onClick={() => void createNewAgentChat()}
          >
            Start new chat
          </Button>
        ) : null}
        <Button
          type="button"
          disabled={!canCreate}
          data-testid="create-chat-submit"
          onClick={() => void create()}
        >
          {submitLabel}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function ActorGroup({
  label,
  actors,
  selected,
  onToggle,
}: {
  label: string;
  actors: ActorPublic[];
  selected: string[];
  onToggle: (actor: ActorPublic) => void;
}) {
  if (actors.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1">
      <div className="font-medium text-muted-foreground text-xs">{label}</div>
      <div className="flex max-h-40 flex-wrap gap-1 overflow-auto">
        {actors.map((actor) => (
          <button
            key={actor.id}
            type="button"
            aria-pressed={selected.includes(actor.id)}
            data-testid={`new-chat-actor-${actor.id}`}
            onClick={() => onToggle(actor)}
            className={cn(
              'flex items-center gap-1.5 rounded-full py-1 pr-2.5 pl-2 text-sm transition-colors',
              selected.includes(actor.id)
                ? 'bg-live/15 text-foreground ring-1 ring-live/40'
                : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <ActorAvatar actor={actor} size="xs" />
            <span className="max-w-36 truncate">{actor.displayName}</span>
            <ActorKindBadge kind={actor.kind} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function openCreateChatDialog(): Promise<string | null> {
  return dialog.open<string | null, Record<string, never>>(CreateChatDialog, { data: {} });
}
