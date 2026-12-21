import { memo, type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { cn } from '@/shared/lib/utils';
import type { AgentAvatarEmoji, AgentStatus } from '../model/agent';
import { CatMascot, GhostMascot, RobotMascot } from './agent-live-emoji-mascots-a';
import { AlienMascot, BlobMascot, OwlMascot } from './agent-live-emoji-mascots-b';
import { FoxMascot, JellyMascot } from './agent-live-emoji-mascots-c';
import type { MascotParts } from './agent-live-emoji-parts';
import './agent-live-emoji.css';
import './agent-live-emoji-keyframes.css';
import './agent-live-emoji-states.css';

export interface AgentLiveEmojiProps {
  variant?: AgentAvatarEmoji;
  state?: AgentStatus;
  animated?: boolean;
  className?: string;
}

type AvatarLayer = 'back' | 'mid' | 'eyes' | 'face' | 'front';

const MASCOTS: Record<AgentAvatarEmoji, (state: AgentStatus) => MascotParts> = {
  robot: (state) => RobotMascot({ state }),
  cat: (state) => CatMascot({ state }),
  ghost: (state) => GhostMascot({ state }),
  alien: (state) => AlienMascot({ state }),
  blob: (state) => BlobMascot({ state }),
  owl: (state) => OwlMascot({ state }),
  jelly: (state) => JellyMascot({ state }),
  fox: (state) => FoxMascot({ state }),
};

/**
 * Built-in animated mascot avatars. Animated copies split the mascot into
 * depth planes rendered as separate SVG boxes inside a CSS 3D stage for
 * pseudo-3D parallax without WebGL or canvas. Every animation targets only
 * transform and opacity on HTML layer wrappers so WebKit can keep it on the
 * compositor; static copies render a single flat SVG with no 3D context.
 */
export const AgentLiveEmoji = memo(function AgentLiveEmoji({
  variant = 'robot',
  state = 'idle',
  animated = false,
  className,
}: AgentLiveEmojiProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const stageRef = useRef<HTMLSpanElement>(null);
  const glossRef = useRef<HTMLSpanElement>(null);
  usePointerDepth({ rootRef, stageRef, glossRef, enabled: animated });
  const parts = MASCOTS[variant](state);
  if (!animated) {
    return (
      <span
        ref={rootRef}
        aria-hidden="true"
        data-avatar-emoji={variant}
        data-avatar-state={state}
        data-avatar-animated="false"
        className={cn('agent-live-emoji', className)}
      >
        <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className="agent-live-emoji__flat">
          {parts.back}
          {parts.mid}
          {parts.eyes}
          {parts.face}
          {parts.front}
        </svg>
        <span className="agent-live-emoji__gloss" />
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
      className={cn('agent-live-emoji agent-live-emoji--animated', className)}
    >
      <span ref={stageRef} className="agent-live-emoji__stage">
        <span className="agent-live-emoji__rig">
          <EmojiLayer layer="back" content={parts.back} />
          <EmojiLayer layer="mid" content={parts.mid} />
          <EmojiLayer layer="eyes" content={parts.eyes} />
          <EmojiLayer layer="face" content={parts.face} />
          <EmojiLayer layer="front" content={parts.front} />
          <span ref={glossRef} className="agent-live-emoji__gloss" />
        </span>
      </span>
    </span>
  );
});

function EmojiLayer({ layer, content }: { layer: AvatarLayer; content: ReactNode }) {
  return (
    <span className={cn('agent-live-emoji__plane', `agent-live-emoji__plane--${layer}`)}>
      <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className="agent-live-emoji__layer">
        {content}
      </svg>
    </span>
  );
}

interface PointerDepthArgs {
  rootRef: RefObject<HTMLSpanElement | null>;
  stageRef: RefObject<HTMLSpanElement | null>;
  glossRef: RefObject<HTMLSpanElement | null>;
  enabled: boolean;
}

/**
 * Pointer tilt runs only while the pointer is over the avatar itself: no
 * window-level move listeners, no per-move layout reads, and no work once the
 * spring settles.
 */
function usePointerDepth({ rootRef, stageRef, glossRef, enabled }: PointerDepthArgs): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const element = rootRef.current;
    const stage = stageRef.current;
    const gloss = glossRef.current;
    if (!element || !stage || !gloss || typeof window === 'undefined') {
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
      gloss.style.transform = `translate3d(${(-currentX * 0.35).toFixed(3)}em, ${(-currentY * 0.35).toFixed(3)}em, 0.6em)`;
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
  }, [enabled, rootRef, stageRef, glossRef]);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
