import type { UpdateIssueBody } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { useIssueStore } from '@/entities/issue';
import { formatDayKey } from '@/shared/lib/format-clock';
import { updateIssuePatch } from '../../model/issues';
import {
  addDays,
  clampDue,
  clampStart,
  dayIndex,
  dayKeyOf,
  issueSpan,
  ROADMAP_DROP_LENGTH_DAYS,
} from '../../model/roadmap-time';

export type RoadmapDragMode = 'move' | 'start' | 'end';

export interface RoadmapDragPreview {
  issueId: string;
  start: number;
  end: number;
}

export interface RoadmapDragBubble {
  x: number;
  y: number;
  label: string;
}

export interface RoadmapDragController {
  preview: RoadmapDragPreview | null;
  bubble: RoadmapDragBubble | null;
  handlePointerDown: (
    event: ReactPointerEvent<HTMLElement>,
    issue: IssueRecord,
    mode: RoadmapDragMode,
  ) => void;
  handlePointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  suppressClick: () => boolean;
}

interface Gesture {
  issue: IssueRecord;
  kind: 'bar' | 'milestone';
  mode: RoadmapDragMode;
  pointerId: number;
  originX: number;
  originY: number;
  start: number;
  end: number;
  pxPerDay: number;
  moved: boolean;
}

interface DaySpan {
  start: number;
  end: number;
}

const DRAG_THRESHOLD_PX = 3;

function dragSpan(gesture: Gesture, delta: number): DaySpan {
  if (gesture.mode === 'move') {
    return { start: gesture.start + delta, end: gesture.end + delta };
  }
  if (gesture.mode === 'start') {
    return { start: clampStart(gesture.start + delta, gesture.end), end: gesture.end };
  }
  return { start: gesture.start, end: clampDue(gesture.start, gesture.end + delta) };
}

function bubbleLabel(kind: 'bar' | 'milestone', span: DaySpan): string {
  if (kind === 'milestone' || span.start === span.end) {
    return formatDayKey(dayKeyOf(span.start));
  }
  return `${formatDayKey(dayKeyOf(span.start))} – ${formatDayKey(dayKeyOf(span.end))}`;
}

function commitBody(gesture: Gesture, span: DaySpan, live: IssueRecord): UpdateIssueBody | null {
  const originalStart = dayIndex(live.startDate);
  const originalDue = dayIndex(live.dueDate);
  const body: UpdateIssueBody = {};
  if (gesture.kind === 'milestone') {
    if (originalStart !== null && span.start !== originalStart) {
      body.startDate = dayKeyOf(span.start);
    } else if (originalDue !== null && span.end !== originalDue) {
      body.dueDate = dayKeyOf(span.end);
    }
    return Object.keys(body).length > 0 ? body : null;
  }
  if (span.start !== originalStart) {
    body.startDate = dayKeyOf(span.start);
  }
  if (span.end !== originalDue) {
    body.dueDate = dayKeyOf(span.end);
  }
  return Object.keys(body).length > 0 ? body : null;
}

export function useRoadmapDrag(orgId: string, pxPerDay: number): RoadmapDragController {
  const gestureRef = useRef<Gesture | null>(null);
  const suppressClickRef = useRef(false);
  const commitTokenRef = useRef(0);
  const [preview, setPreview] = useState<RoadmapDragPreview | null>(null);
  const [bubble, setBubble] = useState<RoadmapDragBubble | null>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!active) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      const gesture = gestureRef.current;
      if (gesture === null) {
        return;
      }
      gestureRef.current = null;
      suppressClickRef.current = true;
      setPreview(null);
      setBubble(null);
      setActive(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLElement>,
    issue: IssueRecord,
    mode: RoadmapDragMode,
  ) => {
    if (event.button !== 0) {
      return;
    }
    const span = issueSpan(issue);
    if (span === null || (span.kind === 'milestone' && mode !== 'move')) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClickRef.current = false;
    gestureRef.current = {
      issue,
      kind: span.kind,
      mode,
      pointerId: event.pointerId,
      originX: event.clientX,
      originY: event.clientY,
      start: span.start,
      end: span.end,
      pxPerDay,
      moved: false,
    };
    setActive(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - gesture.originX;
    const dy = event.clientY - gesture.originY;
    if (!gesture.moved && Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) {
      return;
    }
    gesture.moved = true;
    const span = dragSpan(gesture, Math.round(dx / gesture.pxPerDay));
    setPreview({ issueId: gesture.issue.id, start: span.start, end: span.end });
    setBubble({
      x: event.clientX,
      y: event.clientY,
      label: bubbleLabel(gesture.kind, span),
    });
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
    setActive(false);
    setBubble(null);
    if (!gesture.moved) {
      setPreview(null);
      return;
    }
    suppressClickRef.current = true;
    const live = useIssueStore.getState().byId(gesture.issue.id);
    if (
      live === undefined ||
      dayIndex(live.startDate) !== dayIndex(gesture.issue.startDate) ||
      dayIndex(live.dueDate) !== dayIndex(gesture.issue.dueDate)
    ) {
      setPreview(null);
      return;
    }
    const span = dragSpan(
      gesture,
      Math.round((event.clientX - gesture.originX) / gesture.pxPerDay),
    );
    const body = commitBody(gesture, span, live);
    if (body === null) {
      setPreview(null);
      return;
    }
    const token = commitTokenRef.current + 1;
    commitTokenRef.current = token;
    void updateIssuePatch(orgId, gesture.issue.id, body).finally(() => {
      if (commitTokenRef.current === token) {
        setPreview(null);
      }
    });
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) {
      return;
    }
    gestureRef.current = null;
    setActive(false);
    setPreview(null);
    setBubble(null);
  };

  const suppressClick = () => {
    if (!suppressClickRef.current) {
      return false;
    }
    suppressClickRef.current = false;
    return true;
  };

  return {
    preview,
    bubble,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    suppressClick,
  };
}

export function dropDates(day: number): { startDate: string; dueDate: string } {
  return {
    startDate: dayKeyOf(day),
    dueDate: dayKeyOf(addDays(day, ROADMAP_DROP_LENGTH_DAYS - 1)),
  };
}
