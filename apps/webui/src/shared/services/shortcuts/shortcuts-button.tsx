import { KeyboardIcon } from 'lucide-react';
import { shortcutLabel } from '@/shared/config/shortcuts';
import { cn } from '@/shared/lib/utils';
import { useShortcutsStore } from './registry';

export function ShortcutsButton({ className }: { className?: string }) {
  const openDialog = useShortcutsStore((state) => state.openDialog);
  return (
    <button
      type="button"
      title={`Keyboard shortcuts (${shortcutLabel('shortcuts.open')})`}
      aria-label="Keyboard shortcuts"
      data-testid="open-shortcuts"
      onClick={openDialog}
      className={cn(
        'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring',
        className,
      )}
    >
      <KeyboardIcon className="size-4" />
    </button>
  );
}
