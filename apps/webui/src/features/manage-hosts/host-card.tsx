import type { HostView } from '@harnesys/contracts';
import { Card } from '@/shared/ui/card';
import { HostCardActions } from './host-card-actions';
import { HostCardBody } from './host-card-body';
import type { HostCardHandlers } from './host-card-handlers';

export type { HostCardHandlers } from './host-card-handlers';

interface HostCardProps {
  host: HostView;
  busy: boolean;
  localNodeId: string | null;
  handlers: HostCardHandlers;
}

export function HostCard({ host, busy, localNodeId, handlers }: HostCardProps) {
  return (
    <Card
      size="sm"
      className="gap-0 py-0 transition-colors hover:ring-foreground/20"
      data-testid={`host-card-${host.id}`}
    >
      <HostCardBody host={host} onOpen={handlers.onOpen} />
      <HostCardActions host={host} busy={busy} localNodeId={localNodeId} handlers={handlers} />
    </Card>
  );
}
