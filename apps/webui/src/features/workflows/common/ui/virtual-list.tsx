import {
  type Key,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { cn } from '@/shared/lib/utils';
import {
  computeVariableVirtualWindow,
  computeVirtualWindow,
  prefixSums,
  type VirtualListKeyAction,
  virtualListMoveIndex,
} from '../model/virtual-window';

export interface VirtualListRenderState {
  active: boolean;
  selected: boolean;
}

export interface VirtualListProps<T> {
  items: readonly T[];
  /** Fixed row height in px, or a per-item estimator for measured/known row heights. */
  itemHeight: number | ((item: T, index: number) => number);
  /** Explicit viewport height; omit to fill the parent and measure via ResizeObserver. */
  height?: number;
  overscan?: number;
  ariaLabel: string;
  getKey?: (item: T, index: number) => Key;
  renderItem: (item: T, index: number, state: VirtualListRenderState) => ReactNode;
  activeIndex?: number;
  onActiveIndexChange?: (index: number) => void;
  selectedIndex?: number;
  onSelect?: (item: T, index: number) => void;
  className?: string;
  itemClassName?: string;
  testId?: string;
  emptyState?: ReactNode;
}

export function VirtualList<T>({
  items,
  itemHeight,
  height,
  overscan = 4,
  ariaLabel,
  getKey,
  renderItem,
  activeIndex,
  onActiveIndexChange,
  selectedIndex,
  onSelect,
  className,
  itemClassName,
  testId,
  emptyState,
}: VirtualListProps<T>) {
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const [internalActive, setInternalActive] = useState(activeIndex ?? -1);
  useEffect(() => {
    if (height !== undefined) {
      return;
    }
    const element = viewportRef.current;
    if (element === null) {
      return;
    }
    setMeasuredHeight(element.clientHeight);
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      setMeasuredHeight(element.clientHeight);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [height]);
  const fixedHeight = typeof itemHeight === 'number' ? Math.max(1, itemHeight) : null;
  const measureItem = typeof itemHeight === 'function' ? itemHeight : null;
  const heights =
    measureItem === null ? null : items.map((item, index) => Math.max(1, measureItem(item, index)));
  const viewportHeight = height ?? measuredHeight;
  const window =
    heights === null
      ? computeVirtualWindow({
          scrollTop,
          viewportHeight,
          itemCount: items.length,
          itemHeight: fixedHeight ?? 1,
          overscan,
        })
      : computeVariableVirtualWindow({
          scrollTop,
          viewportHeight,
          itemHeights: heights,
          overscan,
        });
  const effectiveActive = activeIndex ?? internalActive;
  const clampedActive =
    effectiveActive < 0 || items.length === 0 ? -1 : Math.min(effectiveActive, items.length - 1);
  const averageHeight =
    heights === null ? (fixedHeight ?? 1) : window.totalHeight / Math.max(1, items.length);
  const pageSize = Math.max(
    1,
    Math.floor(Math.max(1, viewportHeight) / Math.max(1, averageHeight)),
  );
  const setActive = (next: number) => {
    if (activeIndex === undefined) {
      setInternalActive(next);
    }
    onActiveIndexChange?.(next);
  };
  const itemTop = (index: number): number => {
    if (heights === null) {
      return index * (fixedHeight ?? 1);
    }
    return prefixSums(heights)[index] ?? 0;
  };
  const scrollIndexIntoView = (index: number) => {
    const element = viewportRef.current;
    if (element === null) {
      return;
    }
    const top = itemTop(index);
    const itemSize = heights === null ? (fixedHeight ?? 1) : (heights[index] ?? 1);
    let nextScroll = element.scrollTop;
    if (top < nextScroll) {
      nextScroll = top;
    } else if (top + itemSize > nextScroll + Math.max(1, viewportHeight)) {
      nextScroll = top + itemSize - Math.max(1, viewportHeight);
    }
    if (nextScroll !== element.scrollTop) {
      element.scrollTop = nextScroll;
      setScrollTop(nextScroll);
    }
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target !== event.currentTarget &&
      target.closest('input, textarea, select, [contenteditable="true"]') !== null
    ) {
      return;
    }
    if (event.key === 'Enter') {
      if (onSelect !== undefined && clampedActive >= 0) {
        event.preventDefault();
        onSelect(items[clampedActive], clampedActive);
      }
      return;
    }
    const actions: Record<string, VirtualListKeyAction | undefined> = {
      ArrowDown: 'next',
      ArrowUp: 'prev',
      Home: 'first',
      End: 'last',
      PageDown: 'page-next',
      PageUp: 'page-prev',
    };
    const action = actions[event.key];
    if (action === undefined) {
      return;
    }
    event.preventDefault();
    const next = virtualListMoveIndex(clampedActive, action, items.length, pageSize);
    if (next < 0) {
      return;
    }
    setActive(next);
    scrollIndexIntoView(next);
  };
  const listId = testId ?? 'virtual-list';
  if (items.length === 0 && emptyState !== undefined) {
    return (
      <div
        className={cn('min-h-0', className)}
        style={height === undefined ? undefined : { height }}
        data-testid={listId}
      >
        {emptyState}
      </div>
    );
  }
  const visible = items.slice(window.startIndex, window.endIndex);
  return (
    <div
      ref={viewportRef}
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={clampedActive >= 0 ? `${baseId}-item-${clampedActive}` : undefined}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      className={cn(
        'relative min-h-0 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        className,
      )}
      style={height === undefined ? undefined : { height }}
      data-testid={listId}
    >
      <div style={{ height: window.totalHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${window.offsetTop}px)` }}>
          {visible.map((item, offset) => {
            const index = window.startIndex + offset;
            const itemSize = heights === null ? (fixedHeight ?? 1) : (heights[index] ?? 1);
            const active = index === clampedActive;
            const selected = selectedIndex === index;
            return (
              <div
                key={getKey?.(item, index) ?? index}
                id={`${baseId}-item-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                aria-posinset={index + 1}
                aria-setsize={items.length}
                className={cn('overflow-hidden', itemClassName)}
                style={{ height: itemSize }}
                onClick={() => {
                  setActive(index);
                  onSelect?.(item, index);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    setActive(index);
                    onSelect?.(item, index);
                  }
                }}
                data-testid={`${listId}-item-${index}`}
                data-active={active ? 'true' : undefined}
                data-selected={selected ? 'true' : undefined}
              >
                {renderItem(item, index, { active, selected })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
