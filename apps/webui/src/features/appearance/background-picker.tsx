import { CheckIcon } from 'lucide-react';
import {
  UI_BACKGROUND_DESCRIPTIONS,
  UI_BACKGROUND_LABELS,
  UI_BACKGROUNDS,
} from '@/shared/lib/appearance';
import { cn } from '@/shared/lib/utils';
import { AppBackground } from '@/shared/ui/app-background';
import { useTheme } from '@/shared/ui/theme-provider';

export function BackgroundPicker() {
  const { background, setBackground } = useTheme();
  return (
    <div
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
      data-testid="background-select"
    >
      {UI_BACKGROUNDS.map((option) => {
        const selected = background === option;
        const label = UI_BACKGROUND_LABELS[option];
        const description = UI_BACKGROUND_DESCRIPTIONS[option];
        return (
          <button
            key={option}
            type="button"
            aria-pressed={selected}
            aria-label={`${label}: ${description}`}
            title={description}
            data-testid={`background-${option}`}
            onClick={() => setBackground(option)}
            className={cn(
              'flex flex-col gap-1.5 rounded-lg border bg-transparent p-1.5 text-left outline-none transition-colors',
              'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              selected ? 'border-live' : 'border-border hover:border-foreground/25',
            )}
          >
            <span className="relative block h-20 w-full overflow-hidden rounded-md border border-border bg-background">
              <AppBackground variant={option} />
            </span>
            <span className="flex w-full items-center gap-1.5 px-0.5 text-sm">
              {label}
              {selected ? <CheckIcon className="ml-auto size-3.5 text-live" /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
