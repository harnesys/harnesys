import type { ActorPublic, ActorRef, ActorUnitRef } from '@harnesys/contracts';
import { MessageCircleIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import {
  actorMessageDisabledReason,
  actorPrimaryUnit,
  actorStatusLabel,
  actorUnitRoleLabel,
} from '../model/actor';
import { ActorAvatar } from './actor-avatar';
import { ActorKindBadge, ActorStatusBadge } from './actor-badges';

export function ActorCardSheet({
  actor,
  actors,
  open,
  onClose,
  onMessage,
  extra,
}: {
  actor: ActorPublic | null;
  actors: readonly ActorPublic[];
  open: boolean;
  onClose: () => void;
  onMessage?: (actor: ActorPublic) => void;
  extra?: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        data-testid="actor-card-sheet"
      >
        {actor ? (
          <ActorCard actor={actor} actors={actors} onMessage={onMessage} extra={extra} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function ActorCard({
  actor,
  actors,
  onMessage,
  extra,
}: {
  actor: ActorPublic;
  actors: readonly ActorPublic[];
  onMessage?: (actor: ActorPublic) => void;
  extra?: ReactNode;
}) {
  const messageDisabledReason = actorMessageDisabledReason(actor);
  const ownedAgents =
    actor.kind === 'user'
      ? actors.filter((item) => item.kind === 'agent' && item.owner?.id === actor.id)
      : [];
  return (
    <>
      <SheetHeader className="border-b px-5 py-4 pr-12">
        <div className="flex min-w-0 items-center gap-3">
          <ActorAvatar actor={actor} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <SheetTitle className="truncate">{actor.displayName}</SheetTitle>
            <SheetDescription className="flex min-w-0 flex-wrap items-center gap-1.5">
              <ActorKindBadge kind={actor.kind} />
              <ActorStatusBadge status={actor.status} />
              {actor.handle ? (
                <span className="truncate font-mono text-[11px]">@{actor.handle}</span>
              ) : null}
            </SheetDescription>
          </div>
          {onMessage ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={messageDisabledReason !== null}
              title={messageDisabledReason ?? `Message ${actor.displayName}`}
              data-testid={`actor-message-${actor.id}`}
              onClick={() => onMessage(actor)}
            >
              <MessageCircleIcon className="size-3.5" />
              Message
            </Button>
          ) : null}
        </div>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
        {extra}
        <UnitsSection units={actor.units} primary={actorPrimaryUnit(actor)} />
        {actor.kind === 'agent' ? <OwnerSection owner={actor.owner} /> : null}
        <AssignmentsSection count={actor.openAssignments} />
        {actor.kind === 'user' ? <OwnedAgentsSection agents={ownedAgents} /> : null}
      </div>
    </>
  );
}

function UnitsSection({
  units,
  primary,
}: {
  units: readonly ActorUnitRef[];
  primary: ActorUnitRef | null;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <p className="font-medium text-sm">Units</p>
      {units.length === 0 ? (
        <p className="text-muted-foreground text-xs">No unit memberships.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {units.map((unit) => (
            <li
              key={unit.id}
              className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/50 px-2 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate text-sm">{unit.name}</span>
              <RowChip tone={unit.role === 'lead' ? 'accent' : 'neutral'}>
                {actorUnitRoleLabel(unit)}
              </RowChip>
              {unit.isPrimary ? <RowChip tone="ok">Primary</RowChip> : null}
            </li>
          ))}
        </ul>
      )}
      {primary ? (
        <p className="text-[11px] text-muted-foreground">Primary unit: {primary.name}</p>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          No primary unit. Assignment and escalation fall back to the org.
        </p>
      )}
    </section>
  );
}

function OwnerSection({ owner }: { owner: ActorRef | null }) {
  return (
    <section className="flex flex-col gap-1.5">
      <p className="font-medium text-sm">Owner</p>
      {owner ? (
        <div className="flex min-w-0 items-center gap-2 rounded-md border border-border/50 px-2 py-1.5">
          <ActorAvatar actor={owner} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm">{owner.displayName}</span>
          <span className="text-[11px] text-muted-foreground">
            {actorStatusLabel(owner.status)}
          </span>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">No owner configured.</p>
      )}
      {owner?.status === 'departed' ? (
        <p className="text-status-warn text-xs">Owner departed; ask the unit lead to take over.</p>
      ) : null}
    </section>
  );
}

function AssignmentsSection({ count }: { count: number | null }) {
  return (
    <section className="flex flex-col gap-1.5">
      <p className="font-medium text-sm">Open assignments</p>
      {count === null ? (
        <p className="text-muted-foreground text-xs">Assignment count unavailable.</p>
      ) : (
        <p className="text-sm">
          {count} open assignment{count === 1 ? '' : 's'}
        </p>
      )}
    </section>
  );
}

function OwnedAgentsSection({ agents }: { agents: readonly ActorPublic[] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <p className="font-medium text-sm">Agents owned</p>
      {agents.length === 0 ? (
        <p className="text-muted-foreground text-xs">No agents owned.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {agents.map((agent) => (
            <li
              key={agent.id}
              className="flex min-w-0 items-center gap-2 rounded-md border border-border/50 px-2 py-1.5"
            >
              <ActorAvatar actor={agent} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm">{agent.displayName}</span>
              <ActorStatusBadge status={agent.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
