import type { ThreadKind, ThreadOrigin } from '@harnesys/studio-shared';
import {
  CalendarClockIcon,
  MessagesSquareIcon,
  SquareKanbanIcon,
  UserRoundIcon,
  WorkflowIcon,
} from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { ChannelIcon } from '@/shared/ui/icon';

export function threadKindInk(kind: ThreadKind, origin?: ThreadOrigin): string | null {
  if (origin === 'automation') {
    return null;
  }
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
  origin,
  className,
  icon,
  color,
}: {
  kind: ThreadKind;
  origin?: ThreadOrigin;
  className?: string;
  icon?: string | null;
  color?: string | null;
}) {
  const ink = threadKindInk(kind, origin);
  if (origin === 'automation') {
    return <CalendarClockIcon className={cn(className, ink)} aria-hidden />;
  }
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
