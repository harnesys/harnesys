import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function TabScrollControls({
  canScrollLeft,
  canScrollRight,
  onScrollLeft,
  onScrollRight,
}: {
  canScrollLeft: boolean;
  canScrollRight: boolean;
  onScrollLeft: () => void;
  onScrollRight: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5" data-testid="ide-tab-scroll-controls">
      <Button
        variant="ghost"
        size="icon-sm"
        title="Scroll tabs left"
        aria-label="Scroll tabs left"
        data-testid="ide-tabs-scroll-left"
        disabled={!canScrollLeft}
        className="text-muted-foreground"
        onClick={onScrollLeft}
      >
        <ChevronLeftIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title="Scroll tabs right"
        aria-label="Scroll tabs right"
        data-testid="ide-tabs-scroll-right"
        disabled={!canScrollRight}
        className="text-muted-foreground"
        onClick={onScrollRight}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  );
}
