import type { ReactNode } from 'react';
import type { AgentStatus } from '../model/agent';

export interface MascotParts {
  back: ReactNode;
  mid: ReactNode;
  eyes: ReactNode;
  face: ReactNode;
  front: ReactNode;
}

export function GroundShadow() {
  return (
    <ellipse className="agent-live-emoji__ground-shadow" cx="16" cy="30.4" rx="8.2" ry="1.5" />
  );
}

export function Sparkles() {
  return (
    <g className="agent-live-emoji__sparkles">
      <path d="M26.6 8.4 L27.2 6.8 L27.8 8.4 L29.4 9 L27.8 9.6 L27.2 11.2 L26.6 9.6 L25 9 Z" />
      <circle cx="5.3" cy="10" r="0.8" />
    </g>
  );
}

export function MascotMouth({ state }: { state: AgentStatus }) {
  if (state === 'waiting') {
    return <circle className="agent-live-emoji__mouth-o" cx="16" cy="23.3" r="1.05" />;
  }
  if (state === 'error') {
    return <path className="agent-live-emoji__mouth" d="M13.8 24.4 Q16 22.5 18.2 24.4" />;
  }
  if (state === 'offline') {
    return <path className="agent-live-emoji__mouth" d="M14.4 23.9 Q16 24.3 17.6 23.9" />;
  }
  if (state === 'running') {
    return <path className="agent-live-emoji__mouth" d="M13.1 22.8 Q16 25.6 18.9 22.8" />;
  }
  return <path className="agent-live-emoji__mouth" d="M13.5 23 Q16 25.2 18.5 23" />;
}

export function MascotEyeCore({
  cx,
  cy,
  outerR,
  innerR,
  glintX,
  glintY,
  glintR,
}: {
  cx: number;
  cy: number;
  outerR: number;
  innerR: number;
  glintX: number;
  glintY: number;
  glintR: number;
}) {
  return (
    <>
      <circle className="agent-live-emoji__iris-outer" cx={cx} cy={cy} r={outerR} />
      <circle className="agent-live-emoji__iris-inner" cx={cx} cy={cy} r={innerR} />
      <circle className="agent-live-emoji__glint" cx={glintX} cy={glintY} r={glintR} />
    </>
  );
}
