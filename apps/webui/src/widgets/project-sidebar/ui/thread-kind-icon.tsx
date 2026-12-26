import type { ThreadKind } from '@harnesys/studio-shared';
import { MessagesSquareIcon, SquareKanbanIcon, UserRoundIcon, WorkflowIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { ChannelIcon } from '@/shared/ui/icon';

export function threadKindInk(kind: ThreadKind): string | null {
  switch (kind) {
    case 'issue':
      return 'text-amber-500/90';
    case 'workflow':
      return 'text-status-violet';
    case 'group':
    case 'chat':
    case 'direct':
    case 'subagent':
      return null;
  }
}

export function ThreadKindIcon({
  kind,
  className,
  icon,
  color,
}: {
  kind: ThreadKind;
  className?: string;
  icon?: string | null;
  color?: string | null;
}) {
  const ink = threadKindInk(kind);
  switch (kind) {
    case 'issue':
      return <SquareKanbanIcon className={cn(className, ink)} aria-hidden />;
    case 'group':
      return <ChannelIcon icon={icon} color={color} className={className} />;
    case 'chat':
      return <MessagesSquareIcon className={cn(className, ink)} aria-hidden />;
    case 'direct':
      return <UserRoundIcon className={cn(className, ink)} aria-hidden />;
    case 'workflow':
      return <WorkflowIcon className={cn(className, ink)} aria-hidden />;
    case 'subagent':
      return <MessagesSquareIcon className={cn(className, ink)} aria-hidden />;
  }
}
