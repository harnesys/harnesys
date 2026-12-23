import type { ReactNode } from 'react';

export interface PackProps {
  prefix: string;
}

export type PackLayerId =
  | 'back'
  | 'ears'
  | 'antenna'
  | 'ring-back'
  | 'mid'
  | 'eyes'
  | 'eyes-open'
  | 'face'
  | 'ring-front';

export interface PackLayer {
  id: PackLayerId;
  content: ReactNode;
  /** Extra layer used only by the animated renderer. */
  animatedOnly?: boolean;
}

export function PackDefs({ prefix }: PackProps) {
  return (
    <defs>
      <linearGradient id={`${prefix}-body`} x1="0" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor="var(--pack-hi)" />
        <stop offset=".16" stopColor="var(--pack-light)" />
        <stop offset=".48" stopColor="var(--pack-base)" />
        <stop offset=".78" stopColor="var(--pack-shadow)" />
        <stop offset="1" stopColor="var(--pack-deep)" />
      </linearGradient>
      <linearGradient id={`${prefix}-white`} x1=".15" y1="0" x2=".8" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset=".34" stopColor="var(--pack-shell-hi)" />
        <stop offset=".7" stopColor="var(--pack-shell-shadow)" />
        <stop offset="1" stopColor="var(--pack-shell-deep)" />
      </linearGradient>
      <linearGradient id={`${prefix}-dark`} x1=".2" y1="0" x2=".5" y2="1">
        <stop offset="0" stopColor="#153d55" />
        <stop offset=".28" stopColor="#061a2b" />
        <stop offset="1" stopColor="#010711" />
      </linearGradient>
      <linearGradient id={`${prefix}-cyan`} x1="0" y1="0" x2=".8" y2="1">
        <stop offset="0" stopColor="#baffff" />
        <stop offset=".3" stopColor="#51f5ff" />
        <stop offset=".72" stopColor="#08b6e8" />
        <stop offset="1" stopColor="#07517f" />
      </linearGradient>
      <radialGradient id={`${prefix}-gloss`} cx=".23" cy=".12" r=".92">
        <stop offset="0" stopColor="#fff" stopOpacity=".8" />
        <stop offset=".18" stopColor="#fff" stopOpacity=".27" />
        <stop offset=".52" stopColor="#fff" stopOpacity=".04" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${prefix}-eyeGlow`}>
        <stop offset="0" stopColor="#0deeff" stopOpacity=".5" />
        <stop offset="1" stopColor="#0deeff" stopOpacity="0" />
      </radialGradient>
      <filter id={`${prefix}-shadow`} x="-35%" y="-35%" width="170%" height="180%">
        <feGaussianBlur {...{ in: 'SourceAlpha' }} stdDeviation="5" result="blur" />
        <feOffset dy="7" result="off" />
        <feColorMatrix
          {...{ in: 'off' }}
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0.02  0 0 0 0 0.05  0 0 0 .7 0"
          result="shade"
        />
        <feMerge>
          <feMergeNode {...{ in: 'shade' }} />
          <feMergeNode {...{ in: 'SourceGraphic' }} />
        </feMerge>
      </filter>
      <filter id={`${prefix}-glow`} x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="5" result="b" />
        <feMerge>
          <feMergeNode {...{ in: 'b' }} />
          <feMergeNode {...{ in: 'SourceGraphic' }} />
        </feMerge>
      </filter>
      <filter id={`${prefix}-soft`} x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.2" />
      </filter>
    </defs>
  );
}
