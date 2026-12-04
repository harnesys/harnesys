import type { ActorPublic } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActorAvatar, ActorKindBadge } from '@/entities/actor';
import { openGroupThread } from '@/features/switch-thread';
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
import { ThreadColorPicker, ThreadIconPicker } from '@/shared/ui/thread-appearance-picker';
import { toast } from '@/shared/ui/toast';

export function CreateGroupThreadDialog({ onResolve }: DialogComponentProps<string | null>) {
  const orgId = getActiveOrgId();
  const actors = useQuery({ ...orgActorsQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const me = useQuery({ ...myActorQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [memberActorIds, setMemberActorIds] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const candidates = (actors.data?.items ?? []).filter(
    (actor) => actor.status === 'active' && actor.id !== me.data?.id,
  );
  const people = candidates.filter((actor) => actor.kind === 'user');
  const agents = candidates.filter((actor) => actor.kind === 'agent');
  const canCreate = title.trim().length > 0 && memberActorIds.length > 0 && !pending;

  function toggle(actorId: string): void {
    setMemberActorIds((current) =>
      current.includes(actorId)
        ? current.filter((item) => item !== actorId)
        : [...current, actorId],
    );
  }

  async function create(): Promise<void> {
    setPending(true);
    try {
      const threadId = await openGroupThread({
        memberActorIds,
        title: title.trim(),
        ...(icon ? { icon } : {}),
        ...(color ? { color } : {}),
      });
      onResolve?.(threadId);
    } catch (error) {
      setPending(false);
      toast.add({
        title: 'Could not create channel',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    }
  }

  return (
    <DialogContent layoutKey="create-group-thread">
      <DialogHeader>
        <DialogTitle>New channel</DialogTitle>
        <DialogDescription>
          Pick the people and agents who take part. Channels are shared with the org by default; the
          owner can make one private later.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="channel-name" className="font-medium text-muted-foreground text-xs">
            Name
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="channel-name"
              type="text"
              className="flex-1"
              value={title}
              maxLength={120}
              placeholder="Channel name"
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
            />
            <ThreadIconPicker value={icon} onChange={setIcon} testIdPrefix="channel-icon" />
          </div>
          <ThreadColorPicker value={color} onChange={setColor} testIdPrefix="channel-color" />
        </div>
        <ActorGroup label="People" actors={people} selected={memberActorIds} onToggle={toggle} />
        <ActorGroup label="Agents" actors={agents} selected={memberActorIds} onToggle={toggle} />
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button type="button" disabled={!canCreate} onClick={() => void create()}>
          Create channel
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
  onToggle: (actorId: string) => void;
}) {
  if (actors.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1">
      <div className="font-medium text-muted-foreground text-xs">{label}</div>
      <div className="flex max-h-32 flex-wrap gap-1 overflow-auto">
        {actors.map((actor) => (
          <button
            key={actor.id}
            type="button"
            aria-pressed={selected.includes(actor.id)}
            data-testid={`channel-participant-${actor.id}`}
            onClick={() => onToggle(actor.id)}
            className={cn(
              'flex items-center gap-1.5 rounded-full py-1 pr-2.5 pl-2 text-sm transition-colors',
              selected.includes(actor.id)
                ? 'bg-primary text-primary-foreground'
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

export function openCreateGroupThreadDialog(): Promise<string | null> {
  return dialog.open<string | null, Record<string, never>>(CreateGroupThreadDialog, { data: {} });
}
