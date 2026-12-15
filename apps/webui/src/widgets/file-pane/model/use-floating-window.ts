import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from 'react';
import type { ReferencePeekAnchor } from './reference-peek';

const EDGE = 8;
const DEFAULT_WIDTH = 680;
const DEFAULT_HEIGHT = 480;
const MIN_WIDTH = 420;
const MIN_HEIGHT = 280;

export interface FloatingRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type FloatingInteraction = 'move' | 'resize' | null;

export function useFloatingWindow(key: unknown, anchor: ReferencePeekAnchor) {
  const [state, setState] = useState<{ key: unknown; rect: FloatingRect } | null>(null);
  const [interaction, setInteraction] = useState<FloatingInteraction>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);
  const rect = state && state.key === key ? state.rect : initialRect(anchor);
  const begin = (event: ReactMouseEvent, mode: Exclude<FloatingInteraction, null>) => {
    event.preventDefault();
    cleanupRef.current?.();
    const startRect = rect;
    const startX = event.clientX;
    const startY = event.clientY;
    setInteraction(mode);
    const onMove = (move: MouseEvent) => {
      if (mode === 'move') {
        const maxLeft = Math.max(EDGE, window.innerWidth - startRect.width - EDGE);
        const maxTop = Math.max(EDGE, window.innerHeight - startRect.height - EDGE);
        const left = Math.min(maxLeft, Math.max(EDGE, startRect.left + move.clientX - startX));
        const top = Math.min(maxTop, Math.max(EDGE, startRect.top + move.clientY - startY));
        setState({ key, rect: { ...startRect, left, top } });
        return;
      }
      const minWidth = Math.max(200, Math.min(MIN_WIDTH, window.innerWidth - EDGE * 2));
      const minHeight = Math.max(180, Math.min(MIN_HEIGHT, window.innerHeight - EDGE * 2));
      const maxWidth = Math.max(minWidth, window.innerWidth - startRect.left - EDGE);
      const maxHeight = Math.max(minHeight, window.innerHeight - startRect.top - EDGE);
      const width = Math.min(maxWidth, Math.max(minWidth, startRect.width + move.clientX - startX));
      const height = Math.min(
        maxHeight,
        Math.max(minHeight, startRect.height + move.clientY - startY),
      );
      setState({ key, rect: { ...startRect, width, height } });
    };
    const onUp = () => {
      setInteraction(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      cleanupRef.current = null;
    };
    cleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  return {
    rect,
    interaction,
    onDragStart: (event: ReactMouseEvent) => {
      begin(event, 'move');
    },
    onResizeStart: (event: ReactMouseEvent) => {
      begin(event, 'resize');
    },
  };
}

function initialRect(anchor: ReferencePeekAnchor): FloatingRect {
  const width = Math.min(DEFAULT_WIDTH, Math.max(240, window.innerWidth - EDGE * 2));
  const height = Math.min(DEFAULT_HEIGHT, Math.max(180, window.innerHeight - EDGE * 2));
  const left = Math.max(EDGE, Math.min(anchor.x - 120, window.innerWidth - width - EDGE));
  const below = anchor.y + 18;
  const top =
    below + height <= window.innerHeight - EDGE
      ? below
      : Math.max(EDGE, Math.min(anchor.y - height - 18, window.innerHeight - height - EDGE));
  return { left, top, width, height };
}
