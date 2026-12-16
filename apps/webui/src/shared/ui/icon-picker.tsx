import { BanIcon, ChevronDownIcon, XIcon } from 'lucide-react';
import { DynamicIcon, type IconName } from 'lucide-react/dynamic';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  type IconComponent,
  isLucideIconName,
  LUCIDE_ICON_NAMES,
  lucideIcon,
} from '@/shared/ui/icon';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

const GRID_LIMIT = 60;

export interface IconPickerProps {
  value: string | null;
  onChange: (icon: string | null) => void;
  testIdPrefix: string;
  /** Curated names shown before the rest of the library. */
  suggestions?: readonly string[];
  /** Shows a "no icon" choice; without it a value is always kept. */
  allowNone?: boolean;
  /** `field` is a full-width row with the icon name; `compact` is an icon-only square. */
  variant?: 'field' | 'compact';
  /** Tint applied to the selected option and the trigger. */
  color?: string | null;
  ariaLabel?: string;
}

export function IconPicker({
  value,
  onChange,
  testIdPrefix,
  suggestions = [],
  allowNone = false,
  variant = 'field',
  color = null,
  ariaLabel = 'Icon',
}: IconPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const matches = matchingNames(query, suggestions);
  const visible = matches.slice(0, GRID_LIMIT);
  const CurrentIcon = value ? lucideIcon(value, BanIcon) : null;
  const currentLabel = describeIcon(value);
  const tint = entityColorTintStyle(color);
  const tintClass = entityColorTintClass(color);
  const pick = (icon: string | null) => {
    onChange(icon);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery('');
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size={variant === 'compact' ? 'icon' : 'sm'}
            className={cn(
              variant === 'compact'
                ? cn('size-7', tintClass)
                : 'w-full justify-start gap-2 font-normal',
            )}
            style={variant === 'compact' ? tint : undefined}
            aria-label={ariaLabel}
            data-testid={`${testIdPrefix}-trigger`}
          />
        }
      >
        {variant === 'compact' ? (
          <TriggerIcon icon={CurrentIcon} className="size-4" />
        ) : (
          <>
            <span
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-md"
              style={tint}
            >
              <TriggerIcon icon={CurrentIcon} className="size-3.5" />
            </span>
            <span className={cn('truncate', value === null && 'text-muted-foreground')}>
              {currentLabel}
            </span>
            <ChevronDownIcon className="ml-auto size-3.5 text-muted-foreground" aria-hidden />
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search icons"
          aria-label="Search icons"
          className="mb-2 h-7"
          data-testid={`${testIdPrefix}-search`}
        />
        <div className="grid grid-cols-8 gap-1 sm:grid-cols-10">
          {allowNone ? (
            <IconOption
              label="No icon"
              selected={value === null}
              selectedClass={tintClass}
              selectedStyle={tint}
              testId={`${testIdPrefix}-none`}
              onClick={() => pick(null)}
            >
              <XIcon className="size-4" />
            </IconOption>
          ) : null}
          {visible.map((name) => (
            <IconOption
              key={name}
              label={`Icon ${name}`}
              title={name}
              selected={value === name}
              selectedClass={tintClass}
              selectedStyle={tint}
              testId={`${testIdPrefix}-${name}`}
              onClick={() => pick(name)}
            >
              <DynamicIcon name={name as IconName} className="size-4" />
            </IconOption>
          ))}
        </div>
        {visible.length < matches.length ? (
          <p className="mt-2 text-muted-foreground text-xs">
            Showing {GRID_LIMIT} of {matches.length}. Type to narrow down.
          </p>
        ) : null}
        {matches.length === 0 ? (
          <p className="text-muted-foreground text-xs">No icons match this search.</p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function TriggerIcon({ icon, className }: { icon: IconComponent | null; className: string }) {
  const Icon = icon ?? BanIcon;
  return <Icon className={cn(className, icon === null && 'text-muted-foreground')} aria-hidden />;
}

function describeIcon(value: string | null): string {
  if (value === null) {
    return 'No icon';
  }
  return isLucideIconName(value) ? value : 'Custom icon';
}

function matchingNames(query: string, suggestions: readonly string[]): string[] {
  const needle = query.trim();
  const suggested = new Set(suggestions);
  const matches = (name: string) => needle === '' || name.includes(needle);
  return [
    ...suggestions.filter(matches),
    ...LUCIDE_ICON_NAMES.filter((name) => !suggested.has(name) && matches(name)),
  ];
}

function IconOption({
  label,
  title,
  selected,
  selectedClass,
  selectedStyle,
  testId,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  selected: boolean;
  selectedClass: string;
  selectedStyle: CSSProperties;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={title}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'flex size-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:bg-muted/60',
        selected && cn('text-foreground ring-1 ring-ring/50', selectedClass),
      )}
      style={selected ? selectedStyle : undefined}
    >
      {children}
    </button>
  );
}
