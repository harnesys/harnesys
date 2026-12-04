import type { ActorKind, ActorStatus } from '@harnesys/contracts';
import { BotIcon, UserRoundIcon } from 'lucide-react';
import { RowChip } from '@/shared/ui/capability-rows';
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
