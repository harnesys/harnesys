import type { UpdateIssueBody } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { useIssueStore } from '@/entities/issue';
import { updateIssuePatch } from '../../model/issues';
import {
  addLocalDays,
  formatTimeline,
  instantOfDay,
  parseInstant,
} from '../../model/roadmap-clock';
import {
  clampDue,
  clampStart,
  issueSpan,
  ROADMAP_DROP_LENGTH_DAYS,
  snapDay,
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
  originalStart: number | null;
  originalDue: number | null;
  pxPerDay: number;
  timeZone: string;
  moved: boolean;
}

interface DaySpan {
  start: number;
  end: number;
}

const DRAG_THRESHOLD_PX = 3;

function dragSpan(gesture: Gesture, delta: number): DaySpan {
  if (gesture.mode === 'move') {
    const start = snapDay(gesture.start + delta, gesture.pxPerDay, gesture.timeZone);
    return { start, end: start + (gesture.end - gesture.start) };
  }
  if (gesture.mode === 'start') {
    const start = snapDay(gesture.start + delta, gesture.pxPerDay, gesture.timeZone);
    return { start: clampStart(start, gesture.end), end: gesture.end };
  }
  const end = snapDay(gesture.end + delta, gesture.pxPerDay, gesture.timeZone);
  return { start: gesture.start, end: clampDue(gesture.start, end) };
}

function bubbleLabel(kind: 'bar' | 'milestone', span: DaySpan, timeZone: string): string {
  const start = formatTimeline(instantOfDay(span.start), timeZone, 'dateTime');
  if (kind === 'milestone' || span.start === span.end) {
    return start;
  }
  const end = formatTimeline(instantOfDay(span.end), timeZone, 'dateTime');
  return `${start} – ${end}`;
}

function changed(original: number | null, next: number): boolean {
  return original === null || Math.abs(original - next) >= 1;
}

function commitBody(gesture: Gesture, span: DaySpan): UpdateIssueBody | null {
  const nextStart = Math.round(instantOfDay(span.start));
  const nextDue = Math.round(instantOfDay(span.end));
  const body: UpdateIssueBody = {};
  if (gesture.kind === 'milestone') {
    if (gesture.originalStart !== null && changed(gesture.originalStart, nextStart)) {
      body.startDate = new Date(nextStart).toISOString();
    } else if (gesture.originalDue !== null && changed(gesture.originalDue, nextDue)) {
      body.dueDate = new Date(nextDue).toISOString();
    }
    return Object.keys(body).length > 0 ? body : null;
  }
  if (changed(gesture.originalStart, nextStart)) {
    body.startDate = new Date(nextStart).toISOString();
  }
  if (changed(gesture.originalDue, nextDue)) {
    body.dueDate = new Date(nextDue).toISOString();
  }
  return Object.keys(body).length > 0 ? body : null;
}

export function useRoadmapDrag(
  orgId: string,
  pxPerDay: number,
  timeZone: string,
): RoadmapDragController {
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
    const span = issueSpan(issue, timeZone);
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
      originalStart: parseInstant(issue.startDate, 'start', timeZone),
      originalDue: parseInstant(issue.dueDate, 'due', timeZone),
      pxPerDay,
      timeZone,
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
    const span = dragSpan(gesture, dx / gesture.pxPerDay);
    setPreview({ issueId: gesture.issue.id, start: span.start, end: span.end });
    setBubble({
      x: event.clientX,
      y: event.clientY,
      label: bubbleLabel(gesture.kind, span, gesture.timeZone),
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
      parseInstant(live.startDate, 'start', gesture.timeZone) !== gesture.originalStart ||
      parseInstant(live.dueDate, 'due', gesture.timeZone) !== gesture.originalDue
    ) {
      setPreview(null);
      return;
    }
    const span = dragSpan(gesture, (event.clientX - gesture.originX) / gesture.pxPerDay);
    const body = commitBody(gesture, span);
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

export function dropDates(
  day: number,
  pxPerDay: number,
  timeZone: string,
): { startDate: string; dueDate: string } {
  const start = Math.round(instantOfDay(snapDay(day, pxPerDay, timeZone)));
  return {
    startDate: new Date(start).toISOString(),
    dueDate: new Date(addLocalDays(start, ROADMAP_DROP_LENGTH_DAYS, timeZone)).toISOString(),
  };
}
