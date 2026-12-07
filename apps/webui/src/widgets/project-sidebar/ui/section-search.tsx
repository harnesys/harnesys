import { SearchXIcon } from 'lucide-react';
import { Input } from '@/shared/ui/input';
import { SidebarEmpty } from './sidebar-empty';

export function SectionSearch({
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
    <div className="sticky top-0 z-10 bg-sidebar px-1 pt-0.5 pb-1">
      <Input
        className="min-w-0 flex-1 px-2 text-xs"
        placeholder="Search"
        aria-label={label}
        data-testid={testId}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      />
    </div>
  );
}

export function SectionSearchEmpty({
  onClear,
  testId,
  variant = 'card',
}: {
  onClear: () => void;
  testId: string;
  variant?: 'card' | 'inline';
}) {
  return (
    <SidebarEmpty
      variant={variant}
      title="Nothing matches"
      hint="Clear the search to see everything."
      icon={SearchXIcon}
      actionLabel="Clear search"
      onAction={onClear}
      testId={testId}
    />
  );
}
