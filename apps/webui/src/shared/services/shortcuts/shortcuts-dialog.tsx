import { SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { SHORTCUT_GROUPS, SHORTCUTS } from '@/shared/config/shortcuts';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { ShortcutKeys } from '@/shared/ui/shortcut-keys';
import { useShortcutsStore } from './registry';

function ShortcutsPanel() {
  const registrations = useShortcutsStore((state) => state.registrations);
  const [query, setQuery] = useState('');
  const activeIds = new Set(registrations.map((registration) => registration.id));
  const needle = query.trim().toLowerCase();
  const groups = SHORTCUT_GROUPS.map((group) => ({
    group,
    items: SHORTCUTS.filter(
      (definition) =>
        definition.group === group.id &&
        activeIds.has(definition.id) &&
        (needle.length === 0 || definition.title.toLowerCase().includes(needle)),
    ),
  })).filter((entry) => entry.items.length > 0);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription>Actions available in the current view.</DialogDescription>
      </DialogHeader>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search shortcuts"
          aria-label="Search shortcuts"
          data-testid="shortcuts-search"
          className="pl-8"
        />
      </div>
      <div
        className="flex max-h-[55vh] min-h-0 flex-col gap-4 overflow-y-auto pr-1"
        data-testid="shortcuts-list"
      >
        {groups.length === 0 ? (
          <p className="py-2 text-muted-foreground text-sm">No shortcuts match this view.</p>
        ) : (
          groups.map(({ group, items }) => (
            <section key={group.id} className="flex flex-col gap-1">
              <h3 className="px-1 font-medium text-[11px] text-muted-foreground uppercase tracking-[0.08em]">
                {group.label}
              </h3>
              <div className="flex flex-col gap-0.5">
                {items.map((definition) => (
                  <div
                    key={definition.id}
                    className="flex min-h-8 items-center justify-between gap-3 rounded-md px-2 py-1.5"
                    data-testid={`shortcut-${definition.id}`}
                  >
                    <span className="min-w-0 truncate text-sm">{definition.title}</span>
                    <ShortcutKeys shortcutId={definition.id} all className="shrink-0" />
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </>
  );
}

export function ShortcutsDialog() {
  const open = useShortcutsStore((state) => state.dialogOpen);
  const closeDialog = useShortcutsStore((state) => state.closeDialog);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          closeDialog();
        }
      }}
    >
      <DialogContent
        layoutKey="keyboard-shortcuts"
        className="sm:max-w-lg"
        data-testid="shortcuts-dialog"
      >
        <ShortcutsPanel />
      </DialogContent>
    </Dialog>
  );
}
