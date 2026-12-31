import { useQuery } from '@tanstack/react-query';
import { ZapIcon } from 'lucide-react';
import {
  type ClientAutomation,
  toClientAutomation,
  useAutomationStore,
} from '@/entities/automation';
import type { Thread } from '@/entities/thread';
import { archivedAutomationsQuery } from '@/shared/api/automations';
import { useStudioNavigation } from '@/shared/config/navigation';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function ThreadTriggerButton({ thread, orgId }: { thread: Thread; orgId: string }) {
  const threadOrgId = thread.orgId ?? orgId;
  const automations = useAutomationStore((state) => state.items);
  const matchesThread = (automation: ClientAutomation) =>
    automation.projectId === threadOrgId && automation.threadId === thread.id;
  const linkedAutomations = automations.filter(matchesThread);
  const archivedAutomations = useQuery({
    ...archivedAutomationsQuery(threadOrgId),
    enabled: thread.origin === 'automation' && linkedAutomations.length === 0,
  });
  const threadAutomations =
    linkedAutomations.length > 0
      ? linkedAutomations
      : (archivedAutomations.data ?? []).map(toClientAutomation).filter(matchesThread);
  const { openAutomation } = useStudioNavigation();
  if (threadAutomations.length === 0) {
    return null;
  }
  if (threadAutomations.length > 1) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Open trigger"
              aria-label="Open trigger"
              data-testid="thread-open-trigger"
              className="text-muted-foreground"
            />
          }
        >
          <ZapIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {threadAutomations.map((automation) => (
            <DropdownMenuItem
              key={automation.id}
              data-testid={`thread-open-trigger-${automation.id}`}
              onClick={() => openAutomation(automation.id)}
            >
              {automation.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title="Open trigger"
      aria-label="Open trigger"
      data-testid="thread-open-trigger"
      className="text-muted-foreground"
      onClick={() => openAutomation(threadAutomations[0].id)}
    >
      <ZapIcon />
    </Button>
  );
}
