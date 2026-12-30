import type { ThreadKind, ThreadOrigin } from '@harnesys/studio-shared';
import {
  MessagesSquareIcon,
  SquareKanbanIcon,
  UserRoundIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import {
  entityColorTintClass,
  entityColorTintStyle,
  isCustomColor,
} from '@/shared/lib/entity-colors';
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

export function threadKindTileClass(
  kind: ThreadKind,
  origin?: ThreadOrigin,
  icon?: string | null,
  color?: string | null,
): string {
  if (origin === 'automation' && icon) {
    if (color && !isCustomColor(color)) {
      return entityColorTintClass(color);
    }
    return 'bg-muted-foreground/10';
  }
  if (origin === 'automation') {
    return 'bg-foreground/[0.05] text-muted-foreground';
  }
  switch (kind) {
    case 'issue':
      return 'bg-amber-500/10';
    case 'workflow':
      return 'bg-status-violet/10';
    case 'group':
      return entityColorTintClass(color ?? null);
    case 'chat':
    case 'direct':
    case 'subagent':
      return 'bg-muted-foreground/10 text-muted-foreground';
  }
}

export function threadKindTileStyle(
  origin?: ThreadOrigin,
  icon?: string | null,
  color?: string | null,
): CSSProperties | undefined {
  if (origin === 'automation' && icon && isCustomColor(color ?? null)) {
    return entityColorTintStyle(color ?? null);
  }
  if (origin !== 'automation' && isCustomColor(color ?? null)) {
    return entityColorTintStyle(color ?? null);
  }
  return undefined;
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
    if (icon) {
      return <ChannelIcon icon={icon} color={color} className={className} />;
    }
    return <ZapIcon className={cn(className, ink)} aria-hidden />;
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
