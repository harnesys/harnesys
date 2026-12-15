import { type MouseEvent as ReactMouseEvent, useEffect, useState } from 'react';
import { SOURCE_CONTROL_MESSAGE_HEIGHT_STORAGE_KEY } from '@/shared/config/constants';

const DEFAULT_HEIGHT = 72;
const MIN_HEIGHT = 48;
const MAX_HEIGHT = 320;

function clampHeight(value: number): number {
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, value));
}

function readStoredHeight(): number {
  try {
    const raw = localStorage.getItem(SOURCE_CONTROL_MESSAGE_HEIGHT_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_HEIGHT;
    }
    const value = Number(raw);
    return Number.isFinite(value) ? clampHeight(value) : DEFAULT_HEIGHT;
  } catch {
    return DEFAULT_HEIGHT;
  }
}

export function useCommitMessageHeight() {
  const [height, setHeight] = useState(readStoredHeight);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(SOURCE_CONTROL_MESSAGE_HEIGHT_STORAGE_KEY, String(height));
    } catch {}
  }, [height]);
  const onResizeStart = (event: ReactMouseEvent) => {
    event.preventDefault();
    setDragging(true);
    const startY = event.clientY;
    const startHeight = height;
    const onMove = (move: MouseEvent) => {
      setHeight(clampHeight(startHeight + startY - move.clientY));
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  return { height, dragging, onResizeStart };
}
