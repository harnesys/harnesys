import type { ActorPublic } from '@harnesys/contracts';
import { Trash2Icon } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function AgentManagementActions({
  actor,
  onRemove,
}: {
  actor: ActorPublic;
  onRemove: () => void;
}) {
  return (
    <Button
      type="button"
      variant="destructive"
      size="sm"
      title="Remove agent"
      data-testid={`actor-remove-agent-${actor.id}`}
      onClick={onRemove}
    >
      <Trash2Icon />
      Remove agent
    </Button>
  );
}
