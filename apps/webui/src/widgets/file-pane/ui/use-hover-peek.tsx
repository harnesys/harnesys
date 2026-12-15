import { useEffect, useRef, useState } from 'react';
import type { ProjectFileRef } from '@/features/open-file';
import type { HoverPeekRequest, HoverPeekTrigger } from '../model/hover-peek';
import { HoverPeek } from './hover-peek';

const EDITOR_LEAVE_HIDE_MS = 450;
const POPUP_LEAVE_HIDE_MS = 180;

interface UseHoverPeekArgs {
  project: ProjectFileRef | null;
  path: string;
  hidden?: boolean;
}

export function useHoverPeek({ project, path, hidden = false }: UseHoverPeekArgs) {
  const [request, setRequest] = useState<HoverPeekRequest | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popupHoveredRef = useRef(false);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };
  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, []);
  useEffect(() => {
    if (!hidden) {
      return;
    }
    popupHoveredRef.current = false;
    if (hideTimerRef.current !== null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setRequest(null);
  }, [hidden]);
  const scheduleHide = (immediate = false, delay = EDITOR_LEAVE_HIDE_MS) => {
    clearHideTimer();
    if (immediate) {
      setRequest(null);
      return;
    }
    if (popupHoveredRef.current) {
      return;
    }
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      setRequest(null);
    }, delay);
  };
  const handleDwell = (trigger: HoverPeekTrigger) => {
    if (hiddenRef.current) {
      return;
    }
    clearHideTimer();
    setRequest({
      ...trigger,
      projectId: project?.projectId ?? '',
      ...(project?.worktreeId ? { worktreeId: project.worktreeId } : {}),
      sourcePath: path,
    });
  };
  const cancelHide = () => {
    clearHideTimer();
  };
  const handlePopupEnter = () => {
    popupHoveredRef.current = true;
    clearHideTimer();
  };
  const handlePopupLeave = () => {
    popupHoveredRef.current = false;
    scheduleHide(false, POPUP_LEAVE_HIDE_MS);
  };
  const close = () => {
    popupHoveredRef.current = false;
    clearHideTimer();
    setRequest(null);
  };
  const popup = (
    <HoverPeek
      request={hidden ? null : request}
      onPointerEnter={handlePopupEnter}
      onPointerLeave={handlePopupLeave}
      onPointerMove={cancelHide}
      onClose={close}
    />
  );
  return { onHoverDwell: handleDwell, onHoverLeave: scheduleHide, hoverPeek: popup };
}
