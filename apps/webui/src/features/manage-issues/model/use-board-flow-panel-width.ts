import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import {
  FLOW_PANEL_DEFAULT_WIDTH,
  FLOW_PANEL_MAX_WIDTH,
  FLOW_PANEL_MIN_WIDTH,
  useBoardFlowPanelStore,
} from './board-flow-panel.store';

const KEYBOARD_STEP = 16;

interface ResizeGesture {
  pointerId: number;
  startX: number;
  startWidth: number;
  lastWidth: number;
}

function maxWidthForWindow(): number {
  if (typeof window === 'undefined') {
    return FLOW_PANEL_MAX_WIDTH;
  }
  return Math.min(FLOW_PANEL_MAX_WIDTH, Math.round(window.innerWidth * 0.72));
}

function clampWidth(value: number): number {
  return Math.min(maxWidthForWindow(), Math.max(FLOW_PANEL_MIN_WIDTH, Math.round(value)));
}

export function useBoardFlowPanelWidth() {
  const storedWidth = useBoardFlowPanelStore((state) => state.width);
  const setStoredWidth = useBoardFlowPanelStore((state) => state.setWidth);
  const [width, setWidth] = useState(() => clampWidth(storedWidth));
  const [isResizing, setIsResizing] = useState(false);
  const gestureRef = useRef<ResizeGesture | null>(null);
  const commit = (next: number): void => {
    if (next !== storedWidth) {
      setStoredWidth(next);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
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
      lastWidth: width,
    };
    setIsResizing(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    const next = clampWidth(gesture.startWidth + (gesture.startX - event.clientX));
    if (next === gesture.lastWidth) {
      return;
    }
    gesture.lastWidth = next;
    setWidth(next);
  };

  const finish = (event: PointerEvent<HTMLElement>): void => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    gestureRef.current = null;
    setIsResizing(false);
    if (gesture.lastWidth !== gesture.startWidth) {
      commit(gesture.lastWidth);
    }
  };

  const onPointerCancel = (event: PointerEvent<HTMLElement>): void => {
    if (gestureRef.current?.pointerId !== event.pointerId) {
      return;
    }
    gestureRef.current = null;
    setIsResizing(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const expand = event.key === 'ArrowLeft';
    const shrink = event.key === 'ArrowRight';
    if (!expand && !shrink) {
      return;
    }
    event.preventDefault();
    const next = clampWidth(width + (expand ? KEYBOARD_STEP : -KEYBOARD_STEP));
    if (next === width) {
      return;
    }
    setWidth(next);
    commit(next);
  };

  const onDoubleClick = () => {
    const next = clampWidth(FLOW_PANEL_DEFAULT_WIDTH);
    setWidth(next);
    commit(next);
  };

  return {
    width: clampWidth(width),
    minWidth: FLOW_PANEL_MIN_WIDTH,
    maxWidth: maxWidthForWindow(),
    isResizing,
    onPointerDown,
    onPointerMove,
    onPointerUp: finish,
    onPointerCancel,
    onKeyDown,
    onDoubleClick,
  };
}
