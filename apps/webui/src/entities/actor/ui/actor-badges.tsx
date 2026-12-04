import type { ActorKind, ActorStatus } from '@harnesys/contracts';
import { BotIcon, UserRoundIcon } from 'lucide-react';
import { RowChip } from '@/shared/ui/capability-rows';
import { StatusDot } from '@/shared/ui/status-dot';
import { actorKindLabel, actorStatusLabel, actorStatusTone } from '../model/actor';

export function ActorKindBadge({ kind }: { kind: ActorKind }) {
  return (
    <RowChip tone={kind === 'agent' ? 'info' : 'neutral'}>
      {kind === 'agent' ? (
        <BotIcon className="size-2.5" aria-hidden="true" />
      ) : (
        <UserRoundIcon className="size-2.5" aria-hidden="true" />
      )}
      {actorKindLabel(kind)}
    </RowChip>
  );
}

export function ActorStatusBadge({ status }: { status: ActorStatus }) {
  return <RowChip tone={actorStatusTone(status)}>{actorStatusLabel(status)}</RowChip>;
}

export function ActorStatusLine({ status }: { status: ActorStatus }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs">
      <StatusDot tone={actorStatusTone(status)} />
      <span className="truncate">{actorStatusLabel(status)}</span>
    </span>
  );
}
