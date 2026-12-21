import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import {
  useWorkflowGraphSidePanelStore,
  WORKFLOW_SIDE_PANEL_DEFAULT_WIDTH,
  WORKFLOW_SIDE_PANEL_MAX_WIDTH,
  WORKFLOW_SIDE_PANEL_MIN_WIDTH,
} from './workflow-graph-side-panel.store';

const KEYBOARD_STEP = 16;

interface ResizeGesture {
  pointerId: number;
  startX: number;
  startWidth: number;
  lastWidth: number;
}

export function maxWorkflowSidePanelWidth(): number {
  if (typeof window === 'undefined') {
    return WORKFLOW_SIDE_PANEL_MAX_WIDTH;
  }
  return Math.min(WORKFLOW_SIDE_PANEL_MAX_WIDTH, Math.round(window.innerWidth * 0.72));
}

export function clampWorkflowSidePanelWidth(value: number): number {
  return Math.min(
    maxWorkflowSidePanelWidth(),
    Math.max(WORKFLOW_SIDE_PANEL_MIN_WIDTH, Math.round(value)),
  );
}

export function useWorkflowGraphSidePanel() {
  const storedWidth = useWorkflowGraphSidePanelStore((state) => state.width);
  const setStoredWidth = useWorkflowGraphSidePanelStore((state) => state.setWidth);
  const [width, setWidth] = useState(() => clampWorkflowSidePanelWidth(storedWidth));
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
    const next = clampWorkflowSidePanelWidth(gesture.startWidth + (gesture.startX - event.clientX));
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
    const next = clampWorkflowSidePanelWidth(width + (expand ? KEYBOARD_STEP : -KEYBOARD_STEP));
    if (next === width) {
      return;
    }
    setWidth(next);
    commit(next);
  };

  const onDoubleClick = () => {
    const next = clampWorkflowSidePanelWidth(WORKFLOW_SIDE_PANEL_DEFAULT_WIDTH);
    setWidth(next);
    commit(next);
  };

  return {
    width: clampWorkflowSidePanelWidth(width),
    minWidth: WORKFLOW_SIDE_PANEL_MIN_WIDTH,
    maxWidth: maxWorkflowSidePanelWidth(),
    isResizing,
    onPointerDown,
    onPointerMove,
    onPointerUp: finish,
    onPointerCancel,
    onKeyDown,
    onDoubleClick,
  };
}
