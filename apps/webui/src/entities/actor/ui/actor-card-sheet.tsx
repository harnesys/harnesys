import type { ActorPublic, ActorRef, ActorUnitRef } from '@harnesys/contracts';
import { MessageCircleIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DetailKeyValue,
  DetailKeyValueList,
  DetailSection,
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetFooter,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { Sheet } from '@/shared/ui/sheet';
import { actorMessageDisabledReason, actorPrimaryUnit, actorUnitRoleLabel } from '../model/actor';
import { ActorAvatar } from './actor-avatar';
import { ActorKindBadge, ActorStatusLine } from './actor-badges';

export function ActorCardSheet({
  actor,
  actors,
  open,
  onClose,
  onMessage,
  extra,
  footer,
}: {
  actor: ActorPublic | null;
  actors: readonly ActorPublic[];
  open: boolean;
  onClose: () => void;
  onMessage?: (actor: ActorPublic) => void;
  extra?: ReactNode;
  footer?: ReactNode;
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
      <DetailSheetContent testId="actor-card-sheet">
        {actor ? (
          <ActorCard
            actor={actor}
            actors={actors}
            onMessage={onMessage}
            extra={extra}
            footer={footer}
          />
        ) : null}
      </DetailSheetContent>
    </Sheet>
  );
}

function ActorCard({
  actor,
  actors,
  onMessage,
  extra,
  footer,
}: {
  actor: ActorPublic;
  actors: readonly ActorPublic[];
  onMessage?: (actor: ActorPublic) => void;
  extra?: ReactNode;
  footer?: ReactNode;
}) {
  const messageDisabledReason = actorMessageDisabledReason(actor);
  const primary = actorPrimaryUnit(actor);
  const ownedAgents =
    actor.kind === 'user'
      ? actors.filter((item) => item.kind === 'agent' && item.owner?.id === actor.id)
      : [];
  return (
    <>
      <DetailSheetHeader
        icon={<ActorAvatar actor={actor} size="lg" />}
        title={actor.displayName}
        badges={
          <>
            <ActorKindBadge kind={actor.kind} />
            <ActorStatusLine status={actor.status} />
          </>
        }
        description={
          <>
            {actor.handle ? <span className="font-mono text-[11px]">@{actor.handle}</span> : null}
            {actor.handle ? <span>·</span> : null}
            <span className="truncate">
              {primary
                ? `${primary.name} · ${actorUnitRoleLabel(primary)} · primary unit`
                : 'No primary unit'}
            </span>
          </>
        }
      />
      <DetailSheetBody>
        {extra ? <DetailSection title="Access">{extra}</DetailSection> : null}
        <UnitsSection units={actor.units} primary={primary} />
        {actor.kind === 'agent' ? <OwnerSection owner={actor.owner} /> : null}
        <WorkloadSection count={actor.openAssignments} last={actor.kind === 'agent'} />
        {actor.kind === 'user' ? <OwnedAgentsSection agents={ownedAgents} /> : null}
      </DetailSheetBody>
      <DetailSheetFooter>
        {footer}
        {onMessage ? (
          <>
            <span className="flex-1" />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={messageDisabledReason !== null}
              title={messageDisabledReason ?? `Message ${actor.displayName}`}
              data-testid={`actor-message-${actor.id}`}
              onClick={() => onMessage(actor)}
            >
              <MessageCircleIcon />
              Message
            </Button>
          </>
        ) : null}
      </DetailSheetFooter>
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
    <DetailSection title="Units" count={units.length}>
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
      {primary ? null : (
        <p className="text-[11px] text-muted-foreground">
          No primary unit. Assignment and escalation fall back to the org.
        </p>
      )}
    </DetailSection>
  );
}

function OwnerSection({ owner }: { owner: ActorRef | null }) {
  return (
    <DetailSection title="Owner">
      {owner ? (
        <div className="flex min-w-0 items-center gap-2 rounded-md border border-border/50 px-2 py-1.5">
          <ActorAvatar actor={owner} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm">{owner.displayName}</span>
          <ActorStatusLine status={owner.status} />
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">No owner configured.</p>
      )}
      {owner?.status === 'departed' ? (
        <p className="text-status-warn text-xs">Owner departed; ask the unit lead to take over.</p>
      ) : null}
    </DetailSection>
  );
}

function WorkloadSection({ count, last }: { count: number | null; last: boolean }) {
  return (
    <DetailSection title="Workload" className={last ? 'border-b-0' : undefined}>
      <DetailKeyValueList>
        <DetailKeyValue label="Open assignments">
          {count === null ? (
            <span className="text-muted-foreground">Unavailable</span>
          ) : (
            <span className="font-mono tabular-nums">
              {count} open assignment{count === 1 ? '' : 's'}
            </span>
          )}
        </DetailKeyValue>
      </DetailKeyValueList>
    </DetailSection>
  );
}

function OwnedAgentsSection({ agents }: { agents: readonly ActorPublic[] }) {
  return (
    <DetailSection title="Agents owned" count={agents.length} className="border-b-0">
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
              <ActorStatusLine status={agent.status} />
            </li>
          ))}
        </ul>
      )}
    </DetailSection>
  );
}
