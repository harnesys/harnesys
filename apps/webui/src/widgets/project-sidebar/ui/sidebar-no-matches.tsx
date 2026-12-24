import { FilterIcon } from 'lucide-react';
import { SidebarEmpty } from './sidebar-empty';

export function SidebarNoMatches({
  hint,
  onReset,
  testId,
  resetTestId,
  resetLabel = 'Reset filters',
}: {
  hint: string;
  onReset: () => void;
  testId: string;
  resetTestId: string;
  resetLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <SidebarEmpty icon={FilterIcon} title="Nothing matches" hint={hint} testId={testId} />
      <button
        type="button"
        className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
        data-testid={resetTestId}
        onClick={onReset}
      >
        {resetLabel}
      </button>
    </div>
  );
}
