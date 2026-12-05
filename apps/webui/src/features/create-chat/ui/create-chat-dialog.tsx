import type { ActorPublic } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActorPickerMenu, actorPickerGroups } from '@/entities/actor';
import { openActorChat, openGroupThread, openNewThread } from '@/features/switch-thread';
import { myActorQuery, orgActorsQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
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
    <DialogContent
      layoutKey="create-chat"
      className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-md"
    >
      <DialogHeader>
        <DialogTitle>New chat</DialogTitle>
        <DialogDescription>
          Pick one person for a private direct message, several people or agents for a group, or one
          agent to reopen your latest chat with it.
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto">
        <div className="rounded-lg border border-border/60 p-2">
          <ActorPickerMenu
            groups={actorPickerGroups(candidates)}
            selection="multi"
            checkedIds={selected}
            searchPlaceholder="Search people and agents"
            emptyText="No one available to chat with"
            className="min-w-0"
            listClassName="max-h-none"
            onPick={(entry) => {
              if (entry.kind === 'actor') {
                toggle(entry.actor);
              }
            }}
          />
        </div>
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

export function openCreateChatDialog(): Promise<string | null> {
  return dialog.open<string | null, Record<string, never>>(CreateChatDialog, { data: {} });
}
