import { SearchIcon, SearchXIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import {
  isSectionSearchOpen,
  type SidebarSearchSection,
  useSectionSearchStore,
} from '../model/section-search.store';
import { SidebarEmpty } from './sidebar-empty';

export function SectionSearchInput({
  value,
  onValueChange,
  label,
  testId,
}: {
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  testId: string;
}) {
  return (
    <div className="sticky top-0 z-10 mb-1 bg-sidebar pt-0.5">
      <Input
        className="min-w-0 px-2 text-xs"
        placeholder="Search"
        aria-label={label}
        data-testid={testId}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      />
    </div>
  );
}

export function SectionSearch({
  section,
  value,
  onValueChange,
  label,
  testId,
}: {
  section: SidebarSearchSection;
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  testId: string;
}) {
  const open = useSectionSearchStore((state) => isSectionSearchOpen(state, section));
  if (!open) {
    return null;
  }
  return (
    <SectionSearchInput value={value} onValueChange={onValueChange} label={label} testId={testId} />
  );
}

export function SectionSearchMenuItem({
  open,
  hasQuery,
  onToggle,
  section,
}: {
  open: boolean;
  hasQuery: boolean;
  onToggle: () => void;
  section: string;
}) {
  return (
    <DropdownMenuItem
      data-testid={`${section}-search-toggle`}
      aria-expanded={open}
      onClick={onToggle}
    >
      <SearchIcon
        className={
          open || hasQuery
            ? 'size-3.5 text-sidebar-foreground/70'
            : 'size-3.5 text-sidebar-foreground/50'
        }
      />
      {open ? 'Hide search' : 'Search'}
    </DropdownMenuItem>
  );
}

export function SectionSearchButton({ section }: { section: SidebarSearchSection }) {
  const open = useSectionSearchStore((state) => isSectionSearchOpen(state, section));
  const toggleOpen = useSectionSearchStore((state) => state.toggleOpen);
  const label = open ? 'Hide search' : 'Search';
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      title={label}
      aria-label={label}
      aria-expanded={open}
      data-testid={`${section}-search-button`}
      className="text-muted-foreground"
      onClick={() => toggleOpen(section)}
    >
      <SearchIcon
        className={cn(
          'size-3.5',
          open ? 'text-sidebar-foreground/70' : 'text-sidebar-foreground/50',
        )}
      />
    </Button>
  );
}

export function SectionSearchToggle({ section }: { section: SidebarSearchSection }) {
  const open = useSectionSearchStore((state) => isSectionSearchOpen(state, section));
  const query = useSectionSearchStore((state) => state.queries[section]);
  const toggleOpen = useSectionSearchStore((state) => state.toggleOpen);
  return (
    <SectionSearchMenuItem
      open={open}
      hasQuery={query.length > 0}
      onToggle={() => toggleOpen(section)}
      section={section}
    />
  );
}

export function SectionSearchEmpty({ onClear, testId }: { onClear: () => void; testId: string }) {
  return (
    <SidebarEmpty
      title="Nothing matches"
      hint="Clear the search to see everything."
      icon={SearchXIcon}
      actionLabel="Clear search"
      onAction={onClear}
      testId={testId}
    />
  );
}
