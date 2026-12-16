import { SearchIcon, SearchXIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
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

export function SectionSearchButton({
  open,
  hasQuery,
  onToggle,
  label,
  testId,
}: {
  open: boolean;
  hasQuery: boolean;
  onToggle: () => void;
  label: string;
  testId: string;
}) {
  const title = open ? `Hide ${label.toLowerCase()}` : `Search ${label.toLowerCase()}`;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      title={title}
      aria-label={title}
      aria-expanded={open}
      data-testid={testId}
      className="relative"
      onClick={onToggle}
    >
      <SearchIcon
        className={
          open || hasQuery
            ? 'size-3.5 text-sidebar-foreground/70 group-hover/button:text-sidebar-foreground'
            : 'size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground'
        }
      />
    </Button>
  );
}

export function SectionSearchToggle({ section }: { section: SidebarSearchSection }) {
  const open = useSectionSearchStore((state) => isSectionSearchOpen(state, section));
  const query = useSectionSearchStore((state) => state.queries[section]);
  const toggleOpen = useSectionSearchStore((state) => state.toggleOpen);
  return (
    <SectionSearchButton
      open={open}
      hasQuery={query.length > 0}
      onToggle={() => toggleOpen(section)}
      label={SEARCH_LABELS[section]}
      testId={`${section}-search-toggle`}
    />
  );
}

const SEARCH_LABELS: Record<SidebarSearchSection, string> = {
  inbox: 'Inbox',
  issues: 'Issues',
  projects: 'Sources',
  dashboards: 'Dashboards',
  git: 'Git changes',
  terminal: 'Terminals',
};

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
