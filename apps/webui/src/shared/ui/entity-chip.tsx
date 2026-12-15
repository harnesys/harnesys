import {
  AtSignIcon,
  BotIcon,
  CalendarClockIcon,
  HardDriveIcon,
  type LucideIcon,
  MessageSquareTextIcon,
  MousePointerClickIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  WebhookIcon,
  ZapIcon,
} from 'lucide-react';
import type { EntityKind } from '@/shared/lib/entity-kinds';
import { cn } from '@/shared/lib/utils';
import { FileTypeIcon } from '@/shared/ui/icons';

const ENTITY_ICONS: Record<Exclude<EntityKind, 'file'>, LucideIcon> = {
  skill: ZapIcon,
  terminal: SquareTerminalIcon,
  source: HardDriveIcon,
  board: SquareKanbanIcon,
  schedule: CalendarClockIcon,
  webhook: WebhookIcon,
  mention: AtSignIcon,
  agent: BotIcon,
  thread: MessageSquareTextIcon,
  'preview-element': MousePointerClickIcon,
};

export function EntityChipIcon({ kind, ref }: { kind: EntityKind; ref?: string }) {
  if (kind === 'file') {
    return <FileTypeIcon name={ref ?? ''} size="xs" />;
  }
  const Icon = ENTITY_ICONS[kind];
  return <Icon className="size-3 shrink-0 text-muted-foreground" />;
}

export function EntityChip({
  kind,
  label,
  title,
  className,
}: {
  kind: EntityKind;
  label: string;
  title?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-secondary px-1 py-px align-middle font-medium text-[0.85em] text-secondary-foreground leading-tight',
        className,
      )}
      title={title}
      data-entity-kind={kind}
    >
      <EntityChipIcon kind={kind} ref={label} />
      <span className="truncate">{label}</span>
    </span>
  );
}
