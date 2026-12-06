import { ENTITY_COLOR_HEX, ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import { PipetteIcon } from 'lucide-react';
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

export interface ColorPickerItem {
  value: string;
  label: string;
  color: string;
  extended?: boolean;
}

export type ColorPickerSize = 'sm' | 'md' | 'lg';

export type ColorPickerVariant = 'inline' | 'popover';

interface ColorSwatchSize {
  maxColors: number;
  tile: string;
  dot: string;
}

const SWATCH_SIZE: Record<ColorPickerSize, ColorSwatchSize> = {
  sm: { maxColors: 10, tile: 'h-6', dot: 'size-3' },
  md: { maxColors: 12, tile: 'h-7', dot: 'size-3.5' },
  lg: { maxColors: 14, tile: 'h-8', dot: 'size-4' },
};

const SWATCH_MIN_PX = 32;

const SWATCH_GAP_PX = 4;

const MAX_ROWS = 3;

const NATIVE_PICKER_FALLBACK = '#000000';

const EXTENDED_COLORS: readonly Omit<ColorPickerItem, 'extended' | 'value'>[] = [
  { label: 'Slate', color: '#64748b' },
  { label: 'Indigo', color: '#6366f1' },
  { label: 'Emerald', color: '#10b981' },
  { label: 'Teal', color: '#14b8a6' },
  { label: 'Rose', color: '#f43f5e' },
];

export const COLOR_PALETTE: readonly ColorPickerItem[] = [
  ...ENTITY_COLOR_NAMES.map((name) => ({
    value: name,
    label: `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
    color: ENTITY_COLOR_HEX[name],
  })),
  ...EXTENDED_COLORS.map((item) => ({ ...item, value: item.color, extended: true })),
];

export const HEX_COLOR_PALETTE: readonly ColorPickerItem[] = COLOR_PALETTE.map((item) => ({
  ...item,
  value: item.color,
}));

export interface ColorPickerProps {
  value: string | null;
  onChange: (color: string | null) => void;
  testIdPrefix: string;
  items?: readonly ColorPickerItem[];
  size?: ColorPickerSize;
  variant?: ColorPickerVariant;
  allowDefault?: boolean;
  allowCustom?: boolean;
  ariaLabel?: string;
}

export function ColorPicker(props: ColorPickerProps) {
  const { variant = 'inline', size = 'md', value, items, testIdPrefix, ariaLabel } = props;
  if (variant === 'inline') {
    return <SwatchGrid {...props} />;
  }
  const palette = items ?? COLOR_PALETTE;
  const current = palette.find((item) => item.value === value);
  const currentColor = isCustomValue(palette, value) ? value : current?.color;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Swatch
            label={ariaLabel ?? 'Color'}
            selected={false}
            size={size}
            testId={`${testIdPrefix}-trigger`}
            color={currentColor}
            className={cn('w-12', currentColor ? undefined : 'bg-muted')}
          >
            <span
              className={cn('rounded-full bg-muted-foreground/40', SWATCH_SIZE[size].dot)}
              style={currentColor ? { backgroundColor: currentColor } : undefined}
            />
          </Swatch>
        }
      />
      <PopoverContent align="start" className="w-72">
        <SwatchGrid {...props} />
      </PopoverContent>
    </Popover>
  );
}

function SwatchGrid({
  value,
  onChange,
  testIdPrefix,
  items,
  size = 'md',
  allowDefault,
  allowCustom,
}: ColorPickerProps) {
  const palette = (items ?? COLOR_PALETTE).filter((item) => allowCustom || !item.extended);
  const fixedCount = (allowDefault ? 1 : 0) + (allowCustom ? 1 : 0);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) {
      return;
    }
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  const visibleCount = visibleColors(
    palette,
    value,
    fixedCount,
    width,
    SWATCH_SIZE[size].maxColors,
  );
  const visible = palette.slice(0, visibleCount);
  const columns = (visibleCount + fixedCount) / rowsOf(visibleCount + fixedCount, width);
  const customSelected = isCustomValue(palette, value);
  const nativeValue = customSelected
    ? value
    : (palette.find((item) => item.value === value)?.color ?? NATIVE_PICKER_FALLBACK);
  return (
    <div
      ref={setElement}
      className="grid w-full gap-1"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      data-testid={`${testIdPrefix}-picker`}
    >
      {allowDefault ? (
        <Swatch
          label="Color default"
          selected={value === null}
          testId={`${testIdPrefix}-default`}
          onClick={() => onChange(null)}
          size={size}
          className="bg-muted ring-foreground/60"
        >
          <span className={cn('rounded-full bg-muted-foreground/40', SWATCH_SIZE[size].dot)} />
        </Swatch>
      ) : null}
      {visible.map((item) => (
        <Swatch
          key={item.value}
          label={`Color ${item.label}`}
          selected={value === item.value}
          testId={`${testIdPrefix}-${item.value}`}
          onClick={() => onChange(item.value)}
          size={size}
          color={item.color}
        >
          <span
            className={cn('rounded-full', SWATCH_SIZE[size].dot)}
            style={{ backgroundColor: item.color }}
          />
        </Swatch>
      ))}
      {allowCustom ? (
        <CustomSwatch
          value={nativeValue}
          selected={customSelected}
          testId={`${testIdPrefix}-custom`}
          size={size}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}

function maxColumns(width: number): number {
  if (width <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.floor((width + SWATCH_GAP_PX) / (SWATCH_MIN_PX + SWATCH_GAP_PX));
}

function rowsOf(total: number, width: number): number {
  for (let rows = 1; rows < MAX_ROWS; rows += 1) {
    if (total % rows === 0 && total / rows <= maxColumns(width)) {
      return rows;
    }
  }
  return MAX_ROWS;
}

function visibleColors(
  palette: readonly ColorPickerItem[],
  value: string | null,
  fixedCount: number,
  width: number,
  maxColors: number,
): number {
  const selectedIndex = palette.findIndex((item) => item.value === value);
  const coreCount = palette.filter((item) => !item.extended).length;
  const upper = Math.min(palette.length, maxColors, Math.max(coreCount, selectedIndex + 1));
  for (let rows = 1; rows <= MAX_ROWS; rows += 1) {
    for (let count = upper; count >= Math.min(coreCount, palette.length); count -= 1) {
      const total = count + fixedCount;
      if (total % rows === 0 && total / rows <= maxColumns(width)) {
        return count;
      }
    }
  }
  return Math.min(coreCount, palette.length);
}

function CustomSwatch({
  value,
  selected,
  testId,
  size,
  onChange,
}: {
  value: string;
  selected: boolean;
  testId: string;
  size: ColorPickerSize;
  onChange: (color: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Swatch
        label="Color custom"
        selected={selected}
        testId={testId}
        onClick={() => inputRef.current?.click()}
        size={size}
        color={selected ? value : undefined}
        className={selected ? undefined : 'bg-muted'}
      >
        {selected ? (
          <span
            className={cn('rounded-full', SWATCH_SIZE[size].dot)}
            style={{ backgroundColor: value }}
          />
        ) : (
          <PipetteIcon className={cn('text-muted-foreground', SWATCH_SIZE[size].dot)} aria-hidden />
        )}
      </Swatch>
      <input
        ref={inputRef}
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
    </>
  );
}

function Swatch({
  label,
  selected,
  testId,
  size,
  color,
  className,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  testId: string;
  size: ColorPickerSize;
  color?: string;
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'flex w-full items-center justify-center rounded-md outline-none transition-colors',
        'hover:ring-1 hover:ring-border focus-visible:ring-2 focus-visible:ring-ring/50',
        SWATCH_SIZE[size].tile,
        selected && 'ring-2',
        className,
      )}
      style={swatchStyle(color, selected)}
    >
      {children}
    </button>
  );
}

function swatchStyle(color: string | undefined, selected: boolean): CSSProperties | undefined {
  if (!color) {
    return undefined;
  }
  return {
    backgroundColor: `color-mix(in oklab, ${color} 15%, transparent)`,
    ...(selected ? { '--tw-ring-color': `color-mix(in oklab, ${color} 60%, transparent)` } : {}),
  } as CSSProperties;
}

function isCustomValue(palette: readonly ColorPickerItem[], value: string | null): value is string {
  return value !== null && !palette.some((item) => item.value === value);
}
