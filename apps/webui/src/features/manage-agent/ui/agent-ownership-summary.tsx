import type { ActorRef } from '@harnesys/contracts';
import { ActorAvatar, actorStatusLabel } from '@/entities/actor';

export function AgentOwnershipSummary({
  owner,
  primaryUnitName,
}: {
  owner: ActorRef | null;
  primaryUnitName: string | null;
}) {
  return (
    <div className="grid shrink-0 gap-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2 sm:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          Owner
        </p>
        {owner ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <ActorAvatar actor={owner} size="sm" />
            <span className="truncate text-xs">{owner.displayName}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {actorStatusLabel(owner.status)}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">No owner configured</span>
        )}
        {owner?.status === 'departed' ? (
          <span className="text-[10px] text-status-warn">
            Owner departed; ask the unit lead to take over.
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          Primary unit
        </p>
        <span className="truncate text-xs">{primaryUnitName ?? 'No unit membership'}</span>
      </div>
    </div>
  );
}
