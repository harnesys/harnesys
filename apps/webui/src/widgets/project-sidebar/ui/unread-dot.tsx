import { cn } from '@/shared/lib/utils';

export function UnreadDot({ className }: { className?: string }) {
  return (
    <span
      title="Unread"
      className={cn('size-1.5 shrink-0 rounded-full bg-sidebar-foreground/65', className)}
    >
      <span className="sr-only">Unread</span>
    </span>
  );
}
