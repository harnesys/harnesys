import { type ComponentProps, forwardRef, type ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export interface SidebarCardActionProps
  extends Omit<ComponentProps<'button'>, 'children' | 'type'> {
  label: string;
  icon: ReactNode;
  destructive?: boolean;
  title?: string;
}

export const SidebarCardAction = forwardRef<HTMLButtonElement, SidebarCardActionProps>(
  function SidebarCardAction(
    { label, icon, destructive = false, title = label, className, ...props },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type="button"
        title={title}
        aria-label={label}
        className={cn(
          'inline-flex size-5 shrink-0 items-center justify-center rounded border border-transparent p-0 text-sidebar-foreground/50 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3 [&_svg]:shrink-0',
          destructive
            ? 'hover:bg-sidebar-accent hover:text-destructive focus-visible:text-destructive'
            : 'hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:text-sidebar-foreground',
          className,
        )}
        {...props}
      >
        {icon}
      </button>
    );
  },
);
