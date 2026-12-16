import type { CSSProperties } from 'react';
import { GRAIN_TEXTURE, MASK_FADE } from './app-background-tokens';

function Layer({ style, className }: { style?: CSSProperties; className?: string }) {
  return (
    <div
      aria-hidden
      className={className ?? 'pointer-events-none absolute inset-0'}
      style={style}
    />
  );
}

export function HorizonBackground() {
  return (
    <>
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(60% 42% at 50% 66%, color-mix(in oklab, var(--live) 18%, transparent), transparent 70%)',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'linear-gradient(90deg, transparent, color-mix(in oklab, var(--live) 55%, transparent) 50%, transparent)',
          top: '66%',
          bottom: 'auto',
          height: '1px',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'linear-gradient(to bottom, transparent 66%, color-mix(in oklab, var(--background) 92%, transparent) 100%)',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(ellipse at center, transparent 55%, var(--background) 115%)',
        }}
      />
    </>
  );
}

export function StaticBackground() {
  return (
    <>
      <Layer
        className="pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay"
        style={{ backgroundImage: GRAIN_TEXTURE, backgroundSize: '160px 160px' }}
      />
      <Layer
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'repeating-linear-gradient(to bottom, transparent 0 2px, color-mix(in oklab, var(--foreground) 5%, transparent) 2px 3px)',
          maskImage: MASK_FADE,
          WebkitMaskImage: MASK_FADE,
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, transparent 40%, var(--background) 110%)',
        }}
      />
    </>
  );
}
