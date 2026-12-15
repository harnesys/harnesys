import { type LucideIcon, Maximize2Icon, Minimize2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export type ViewerWidthMode = 'container' | 'full';

export const VIEWER_TOOLBAR_BUTTON = cn(
  'inline-flex size-6 shrink-0 items-center justify-center rounded-md',
  'text-muted-foreground transition-colors',
  'hover:bg-accent hover:text-foreground',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  'disabled:pointer-events-none disabled:opacity-50',
);

export function FileViewerToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg bg-background/55 p-0.5 shadow-sm backdrop-blur-sm transition-colors duration-150 hover:bg-background/90',
        className,
      )}
      data-testid="file-viewer-toolbar"
    >
      {children}
    </div>
  );
}

export function ViewerToolbarButton({
  icon: Icon,
  label,
  testId,
  pressed,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  testId?: string;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      data-testid={testId}
      onClick={onClick}
      className={cn(VIEWER_TOOLBAR_BUTTON, pressed && 'bg-accent text-foreground')}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  );
}

export function ViewerWidthToggle({
  mode,
  onToggle,
}: {
  mode: ViewerWidthMode;
  onToggle: () => void;
}) {
  const isFull = mode === 'full';
  return (
    <ViewerToolbarButton
      icon={isFull ? Minimize2Icon : Maximize2Icon}
      label={isFull ? 'Fixed container width' : 'Full width'}
      testId="viewer-width-toggle"
      onClick={onToggle}
    />
  );
}
