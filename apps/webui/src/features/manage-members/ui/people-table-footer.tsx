import type { ActorPublic } from '@harnesys/contracts';
import { StatusDot } from '@/shared/ui/status-dot';

export function PeopleTableFooter({
  visible,
  total,
  hiddenDeparted,
}: {
  visible: readonly ActorPublic[];
  total: number;
  hiddenDeparted: number;
}) {
  const activeCount = visible.filter((actor) => actor.status === 'active').length;
  const departedCount = visible.filter((actor) => actor.status === 'departed').length;
  const inactiveCount = visible.length - activeCount - departedCount;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-muted-foreground text-xs">
      <span>
        Showing <span className="font-mono tabular-nums">{visible.length}</span> of{' '}
        <span className="font-mono tabular-nums">{total}</span> members
      </span>
      <span className="flex items-center gap-3">
        <span className="flex items-center gap-1.5">
          <StatusDot tone="ok" />
          {activeCount} active
        </span>
        {inactiveCount > 0 ? (
          <span className="flex items-center gap-1.5">
            <StatusDot tone="warn" />
            {inactiveCount} inactive
          </span>
        ) : null}
        {departedCount > 0 ? (
          <span className="flex items-center gap-1.5">
            <StatusDot tone="danger" />
            {departedCount} departed
          </span>
        ) : null}
        {hiddenDeparted > 0 ? (
          <span
            title="Choose Departed in the status filter to see them."
            data-testid="people-departed-hidden"
          >
            {hiddenDeparted} departed hidden
          </span>
        ) : null}
      </span>
    </div>
  );
}
