import { GripHorizontalIcon } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useRef,
} from 'react';

const STORAGE_KEY = 'harnesys.graphTraceMapHeight';
export const DEFAULT_MAP_HEIGHT = 320;
const MIN_HEIGHT = 150;
const MAX_HEIGHT = 720;
const KEY_STEP = 24;

export function clampMapHeight(value: number): number {
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(value)));
}

export function loadMapHeight(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw === null ? Number.NaN : Number(raw);
    if (Number.isFinite(parsed)) {
      return clampMapHeight(parsed);
    }
  } catch {}
  return DEFAULT_MAP_HEIGHT;
}

export function saveMapHeight(height: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(clampMapHeight(height)));
  } catch {}
}

interface ResizeGesture {
  pointerId: number;
  startY: number;
  startHeight: number;
  height: number;
}

export function MapResizeHandle({
  height,
  onChange,
  onCommit,
}: {
  height: number;
  onChange: (height: number) => void;
  onCommit: (height: number) => void;
}) {
  const gestureRef = useRef<ResizeGesture | null>(null);
  const sizeFor = (gesture: ResizeGesture, clientY: number) =>
    clampMapHeight(gesture.startHeight + clientY - gesture.startY);

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: height,
      height,
    };
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    const next = sizeFor(gesture, event.clientY);
    if (next !== gesture.height) {
      gesture.height = next;
      onChange(next);
    }
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    gestureRef.current = null;
    const next = sizeFor(gesture, event.clientY);
    if (next !== gesture.startHeight) {
      onCommit(next);
    }
  };
  const handlePointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId === event.pointerId) {
      gestureRef.current = null;
    }
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    event.preventDefault();
    const next = clampMapHeight(height + (event.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP));
    if (next !== height) {
      onChange(next);
      onCommit(next);
    }
  };
  const handleDoubleClick = () => {
    if (height !== DEFAULT_MAP_HEIGHT) {
      onChange(DEFAULT_MAP_HEIGHT);
      onCommit(DEFAULT_MAP_HEIGHT);
    }
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: interactive splitter must be a focusable separator, not a static rule
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize graph view"
      aria-valuemin={MIN_HEIGHT}
      aria-valuemax={MAX_HEIGHT}
      aria-valuenow={height}
      tabIndex={0}
      data-testid="graph-trace-resize"
      className="absolute inset-x-0 bottom-0 z-10 flex h-4 cursor-row-resize touch-none items-center justify-center outline-none focus-visible:bg-accent/60"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
    >
      <GripHorizontalIcon className="size-3.5 text-muted-foreground/60" />
    </div>
  );
}
