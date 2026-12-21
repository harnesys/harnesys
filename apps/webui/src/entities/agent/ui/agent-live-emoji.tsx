import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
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

type AvatarLayer = 'back' | 'mid' | 'face' | 'front';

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
 * Built-in live-emoji avatars. Each mascot is split into depth layers rendered
 * as separate SVG planes inside a CSS 3D stage, which gives a lightweight
 * pseudo-3D parallax without WebGL or canvas. Colors inherit from the avatar
 * tint through `currentColor`; animations run only when `animated` is true.
 */
export function AgentLiveEmoji({
  variant = 'robot',
  state = 'idle',
  animated = false,
  className,
}: AgentLiveEmojiProps) {
  const ref = useRef<HTMLSpanElement>(null);
  usePointerDepth(ref, animated);
  const parts = MASCOTS[variant](state);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-avatar-emoji={variant}
      data-avatar-state={state}
      data-avatar-animated={animated ? 'true' : 'false'}
      className={cn('agent-live-emoji', animated && 'agent-live-emoji--animated', className)}
    >
      <span className="agent-live-emoji__stage">
        <span className="agent-live-emoji__rig">
          <EmojiLayer layer="back" content={parts.back} />
          <EmojiLayer layer="mid" content={parts.mid} />
          <EmojiLayer layer="face" content={parts.face} />
          <EmojiLayer layer="front" content={parts.front} />
          <span className="agent-live-emoji__gloss" />
        </span>
      </span>
    </span>
  );
}

function EmojiLayer({ layer, content }: { layer: AvatarLayer; content: ReactNode }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn('agent-live-emoji__layer', `agent-live-emoji__layer--${layer}`)}
    >
      {content}
    </svg>
  );
}

function usePointerDepth(ref: RefObject<HTMLSpanElement | null>, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const element = ref.current;
    if (!element || typeof window === 'undefined') {
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let frame = 0;
    const apply = () => {
      element.style.setProperty('--agent-pointer-x', currentX.toFixed(3));
      element.style.setProperty('--agent-pointer-y', currentY.toFixed(3));
      element.style.setProperty('--agent-tilt-x', `${(-currentY * 12).toFixed(2)}deg`);
      element.style.setProperty('--agent-tilt-y', `${(currentX * 14).toFixed(2)}deg`);
      element.style.setProperty('--agent-gloss-x', `${(-currentX * 0.35).toFixed(3)}em`);
      element.style.setProperty('--agent-gloss-y', `${(-currentY * 0.35).toFixed(3)}em`);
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
      }
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(tick);
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        return;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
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
      schedule();
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', reset);
    document.documentElement.addEventListener('pointerleave', reset);
    return () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame);
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('blur', reset);
      document.documentElement.removeEventListener('pointerleave', reset);
    };
  }, [enabled, ref]);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
