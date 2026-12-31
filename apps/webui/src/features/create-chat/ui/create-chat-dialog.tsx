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
    <DialogContent layoutKey="create-chat" className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>New chat</DialogTitle>
        <DialogDescription>
          Choose a person or agent, or select several to start a group.
        </DialogDescription>
      </DialogHeader>
      {isGroup ? (
        <div className="space-y-1.5">
          <label htmlFor="chat-group-title" className="font-medium text-muted-foreground text-xs">
            Group name
          </label>
          <Input
            id="chat-group-title"
            type="text"
            value={groupTitle}
            maxLength={120}
            placeholder="Optional"
            onChange={(event) => setGroupTitle(event.target.value)}
          />
        </div>
      ) : null}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-1">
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
        {direct?.kind === 'user' ? (
          <p className="px-1 text-muted-foreground text-xs">
            Only the two of you can see this conversation.
          </p>
        ) : null}
        {direct?.kind === 'agent' ? (
          <p className="px-1 text-muted-foreground text-xs">
            Opens your latest chat with {direct.displayName}, or start a new one.
          </p>
        ) : null}
        {isGroup ? (
          <p className="px-1 text-muted-foreground text-xs">
            Visible to the organization for now. You can make it private later.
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
            variant="secondary"
            disabled={pending}
            data-testid="create-chat-new"
            onClick={() => void createNewAgentChat()}
          >
            Start new chat
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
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
