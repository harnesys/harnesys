import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useRef,
} from 'react';

const KEYBOARD_STEP = 16;

interface PanelResizeGesture {
  pointerId: number;
  startX: number;
  startWidth: number;
  width: number;
}

export function PanelResizer({
  width,
  min,
  max,
  defaultValue,
  onChange,
  onCommit,
  label,
  testId,
}: {
  width: number;
  min: number;
  max: number;
  defaultValue: number;
  onChange: (width: number) => void;
  onCommit: (width: number) => void;
  label: string;
  testId: string;
}) {
  const gestureRef = useRef<PanelResizeGesture | null>(null);
  const clampWidth = (value: number) => Math.min(max, Math.max(min, value));

  const sizeFor = (gesture: PanelResizeGesture, clientX: number): number =>
    clampWidth(gesture.startWidth + clientX - gesture.startX);

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: width,
      width,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    const next = sizeFor(gesture, event.clientX);
    if (next === gesture.width) {
      return;
    }
    gesture.width = next;
    onChange(next);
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
    const next = sizeFor(gesture, event.clientX);
    if (next !== gesture.startWidth) {
      onCommit(next);
    }
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId !== event.pointerId) {
      return;
    }
    gestureRef.current = null;
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const decrement = event.key === 'ArrowLeft';
    const increment = event.key === 'ArrowRight';
    if (!decrement && !increment) {
      return;
    }
    event.preventDefault();
    const next = clampWidth(width + (increment ? KEYBOARD_STEP : -KEYBOARD_STEP));
    if (next === width) {
      return;
    }
    onChange(next);
    onCommit(next);
  };

  const handleDoubleClick = () => {
    if (width === defaultValue) {
      return;
    }
    onChange(defaultValue);
    onCommit(defaultValue);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: interactive splitter must be a focusable separator, not a static rule
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      data-testid={testId}
      className="relative h-full w-1.5 shrink-0 touch-none outline-none focus-visible:bg-accent"
      style={{ cursor: 'col-resize' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border"
      />
    </div>
  );
}
