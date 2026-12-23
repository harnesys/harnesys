import { memo, type RefObject, useEffect, useId, useRef } from 'react';
import { cn } from '@/shared/lib/utils';
import type { AgentAvatarEmoji, AgentStatus } from '../model/agent';
import { PackMascot, PackMascotStage } from './agent-live-emoji-pack';
import { packMascotPaletteStyle } from './agent-live-emoji-palette';
import './agent-live-emoji.css';
import './agent-live-emoji-motion.css';

export interface AgentLiveEmojiProps {
  variant?: AgentAvatarEmoji;
  state?: AgentStatus;
  color?: string | null;
  animated?: boolean;
  className?: string;
}

/**
 * Built-in 3D-style mascot avatars. Animated copies split each mascot into
 * depth layers rendered as separate SVG boxes inside a CSS 3D stage. Every
 * animation targets only transform and opacity on HTML layer wrappers so
 * WebKit can keep it on the compositor; static copies render one flat SVG.
 */
export const AgentLiveEmoji = memo(function AgentLiveEmoji({
  variant = 'cyclops',
  state = 'idle',
  color = null,
  animated = false,
  className,
}: AgentLiveEmojiProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const stageRef = useRef<HTMLSpanElement>(null);
  const prefix = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const palette = packMascotPaletteStyle(color);
  usePointerDepth({ rootRef, stageRef, enabled: animated });
  if (!animated) {
    return (
      <span
        ref={rootRef}
        aria-hidden="true"
        data-avatar-emoji={variant}
        data-avatar-state={state}
        data-avatar-animated="false"
        style={palette}
        className={cn('agent-live-emoji', className)}
      >
        <PackMascot variant={variant} prefix={prefix} />
      </span>
    );
  }
  return (
    <span
      ref={rootRef}
      aria-hidden="true"
      data-avatar-emoji={variant}
      data-avatar-state={state}
      data-avatar-animated="true"
      style={palette}
      className={cn('agent-live-emoji agent-live-emoji--animated', className)}
    >
      <span ref={stageRef} className="agent-live-emoji__stage">
        <span className="agent-live-emoji__rig">
          <PackMascotStage variant={variant} prefix={prefix} />
        </span>
      </span>
    </span>
  );
});

interface PointerDepthArgs {
  rootRef: RefObject<HTMLSpanElement | null>;
  stageRef: RefObject<HTMLSpanElement | null>;
  enabled: boolean;
}

/**
 * Pointer tilt runs only while the pointer is over the avatar itself: no
 * window-level move listeners, no per-move layout reads, and no work once the
 * spring settles.
 */
function usePointerDepth({ rootRef, stageRef, enabled }: PointerDepthArgs): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const element = rootRef.current;
    const stage = stageRef.current;
    if (!element || !stage || typeof window === 'undefined') {
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    let rect: DOMRect | null = null;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let frame = 0;
    const apply = () => {
      stage.style.transform = `rotateX(${(-currentY * 12).toFixed(2)}deg) rotateY(${(currentX * 14).toFixed(2)}deg)`;
    };
    const tick = () => {
      frame = 0;
      currentX += (targetX - currentX) * 0.16;
      currentY += (targetY - currentY) * 0.16;
      const settled = Math.abs(targetX - currentX) < 0.002 && Math.abs(targetY - currentY) < 0.002;
      if (settled) {
        currentX = targetX;
        currentY = targetY;
      }
      apply();
      if (!settled) {
        frame = requestAnimationFrame(tick);
      } else if (targetX === 0 && targetY === 0) {
        delete element.dataset.avatarTilting;
      }
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(tick);
      }
    };
    const readRect = () => {
      rect = element.getBoundingClientRect();
    };
    const invalidateRect = () => {
      rect = null;
    };
    const onPointerEnter = () => {
      element.dataset.avatarTilting = 'true';
      readRect();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        return;
      }
      element.dataset.avatarTilting = 'true';
      if (!rect) {
        readRect();
      }
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const reach = Math.max(rect.width * 5, 140);
      targetX = clamp((event.clientX - centerX) / reach, -1, 1);
      targetY = clamp((event.clientY - centerY) / reach, -1, 1);
      schedule();
    };
    const reset = () => {
      targetX = 0;
      targetY = 0;
      if (currentX === 0 && currentY === 0) {
        delete element.dataset.avatarTilting;
        return;
      }
      schedule();
    };
    element.addEventListener('pointerenter', onPointerEnter);
    element.addEventListener('pointermove', onPointerMove, { passive: true });
    element.addEventListener('pointerleave', reset);
    element.addEventListener('pointercancel', reset);
    window.addEventListener('resize', invalidateRect, { passive: true });
    window.addEventListener('scroll', invalidateRect, { capture: true, passive: true });
    return () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame);
      }
      element.removeEventListener('pointerenter', onPointerEnter);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerleave', reset);
      element.removeEventListener('pointercancel', reset);
      delete element.dataset.avatarTilting;
      window.removeEventListener('resize', invalidateRect);
      window.removeEventListener('scroll', invalidateRect, true);
    };
  }, [enabled, rootRef, stageRef]);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
