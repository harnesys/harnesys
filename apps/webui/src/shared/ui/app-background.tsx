import { type CSSProperties, useId } from 'react';
import type { UiBackground } from '@/shared/lib/appearance';

const GRAIN_TEXTURE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

const STAR_IMAGE = [
  'radial-gradient(1px 1px at 25px 35px, color-mix(in oklab, var(--foreground) 65%, transparent) 50%, transparent 51%)',
  'radial-gradient(1px 1px at 110px 140px, color-mix(in oklab, var(--foreground) 35%, transparent) 50%, transparent 51%)',
  'radial-gradient(1.5px 1.5px at 70px 90px, color-mix(in oklab, var(--foreground) 55%, transparent) 50%, transparent 51%)',
  'radial-gradient(1px 1px at 160px 20px, color-mix(in oklab, var(--foreground) 30%, transparent) 50%, transparent 51%)',
  'radial-gradient(1px 1px at 40px 150px, color-mix(in oklab, var(--foreground) 50%, transparent) 50%, transparent 51%)',
].join(',');
const STAR_SIZE = '180px 180px, 230px 230px, 310px 310px, 260px 260px, 370px 370px';

const WAVE_ROWS = [0, 1, 2, 3, 4, 5, 6];

export function AppBackground({ variant }: { variant: UiBackground }) {
  switch (variant) {
    case 'dots':
      return <DotsBackground />;
    case 'plain':
      return null;
    case 'aurora':
      return <AuroraBackground />;
    case 'mesh':
      return <MeshBackground />;
    case 'grid':
      return <GridBackground />;
    case 'crosshair':
      return <CrosshairBackground />;
    case 'contour':
      return <ContourBackground />;
    case 'waves':
      return <WavesBackground />;
    case 'stars':
      return <StarsBackground />;
    case 'spotlight':
      return <SpotlightBackground />;
    case 'horizon':
      return <HorizonBackground />;
    case 'grain':
      return <GrainBackground />;
  }
}

function Full({ style, className }: { style?: CSSProperties; className?: string }) {
  return (
    <div
      aria-hidden
      className={className ?? 'pointer-events-none absolute inset-0'}
      style={style}
    />
  );
}

function DotsBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, color-mix(in oklab, var(--live) 11%, transparent), transparent 58%)',
        }}
      />
      <Full
        className="pointer-events-none absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, var(--foreground) 1px, transparent 0)',
          backgroundSize: '16px 16px',
        }}
      />
    </>
  );
}

function AuroraBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage: [
            'radial-gradient(60% 80% at 18% 8%, color-mix(in oklab, var(--live) 26%, transparent), transparent 62%)',
            'radial-gradient(52% 70% at 84% 18%, color-mix(in oklab, var(--status-info) 20%, transparent), transparent 62%)',
            'radial-gradient(64% 64% at 54% 104%, color-mix(in oklab, var(--status-violet) 18%, transparent), transparent 66%)',
            'radial-gradient(40% 50% at 36% 62%, color-mix(in oklab, var(--status-ok) 10%, transparent), transparent 64%)',
          ].join(','),
        }}
      />
      <Full className="pointer-events-none absolute inset-0 opacity-[0.025] [background-image:radial-gradient(circle_at_1px_1px,var(--foreground)_1px,transparent_0)] [background-size:14px_14px]" />
    </>
  );
}

function MeshBackground() {
  return (
    <Full
      style={{
        backgroundImage: [
          'radial-gradient(42% 52% at 0% 0%, color-mix(in oklab, var(--live) 20%, transparent), transparent 70%)',
          'radial-gradient(38% 46% at 100% 0%, color-mix(in oklab, var(--status-ok) 14%, transparent), transparent 70%)',
          'radial-gradient(44% 54% at 100% 100%, color-mix(in oklab, var(--status-info) 18%, transparent), transparent 70%)',
          'radial-gradient(42% 52% at 0% 100%, color-mix(in oklab, var(--status-violet) 16%, transparent), transparent 70%)',
        ].join(','),
      }}
    />
  );
}

function GridBackground() {
  return (
    <>
      <Full
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: [
            'linear-gradient(to right, color-mix(in oklab, var(--foreground) 8%, transparent) 1px, transparent 1px)',
            'linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 8%, transparent) 1px, transparent 1px)',
          ].join(','),
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, black 20%, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 20%, transparent 78%)',
        }}
      />
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, color-mix(in oklab, var(--live) 8%, transparent), transparent 60%)',
        }}
      />
    </>
  );
}

function CrosshairBackground() {
  const patternId = useId();
  return (
    <>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full text-foreground/10"
        style={{
          maskImage: 'radial-gradient(ellipse at center, black 25%, transparent 85%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 25%, transparent 85%)',
        }}
      >
        <defs>
          <pattern id={patternId} width="72" height="72" patternUnits="userSpaceOnUse">
            <path d="M36 30v12M30 36h12" stroke="currentColor" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, color-mix(in oklab, var(--live) 10%, transparent), transparent 55%)',
        }}
      />
    </>
  );
}

function ContourBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage:
            'repeating-radial-gradient(circle at 30% 55%, transparent 0 37px, color-mix(in oklab, var(--foreground) 9%, transparent) 37px 38px)',
          maskImage: 'radial-gradient(circle at 30% 55%, black 15%, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(circle at 30% 55%, black 15%, transparent 78%)',
        }}
      />
      <Full
        style={{
          backgroundImage:
            'radial-gradient(circle at 30% 55%, color-mix(in oklab, var(--live) 12%, transparent), transparent 52%)',
        }}
      />
    </>
  );
}

function WavesBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 100%, color-mix(in oklab, var(--live) 10%, transparent), transparent 60%)',
        }}
      />
      <svg
        aria-hidden
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 size-full text-foreground/10"
      >
        {WAVE_ROWS.map((row) => {
          const y = 340 + row * 46;
          const amp = 34 + (row % 3) * 14;
          return (
            <path
              key={row}
              d={`M-40 ${y} C 180 ${y - amp} 360 ${y + amp} 540 ${y} S 900 ${y - amp} 1080 ${y} S 1360 ${y + amp} 1480 ${y}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          );
        })}
      </svg>
    </>
  );
}

function StarsBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage: [
            'radial-gradient(60% 60% at 72% 24%, color-mix(in oklab, var(--status-info) 14%, transparent), transparent 70%)',
            'radial-gradient(52% 52% at 24% 74%, color-mix(in oklab, var(--live) 12%, transparent), transparent 70%)',
          ].join(','),
        }}
      />
      <Full
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: STAR_IMAGE, backgroundSize: STAR_SIZE }}
      />
    </>
  );
}

function SpotlightBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage:
            'radial-gradient(55% 65% at 50% -12%, color-mix(in oklab, var(--live) 26%, transparent), transparent 66%)',
        }}
      />
      <Full
        style={{
          backgroundImage:
            'conic-gradient(from 180deg at 50% 0%, transparent 32%, color-mix(in oklab, var(--foreground) 5%, transparent) 50%, transparent 68%)',
        }}
      />
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at center, transparent 42%, var(--background) 105%)',
        }}
      />
    </>
  );
}

function HorizonBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage: [
            'radial-gradient(85% 42% at 50% 100%, color-mix(in oklab, var(--live) 20%, transparent), transparent 70%)',
            'linear-gradient(to bottom, transparent 58%, color-mix(in oklab, var(--live) 8%, transparent) 100%)',
          ].join(','),
        }}
      />
      <Full
        style={{
          backgroundImage:
            'linear-gradient(90deg, transparent, color-mix(in oklab, var(--live) 55%, transparent) 50%, transparent)',
          top: '78%',
          bottom: 'auto',
          height: '1px',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-[22%] left-1/2 size-64 -translate-x-1/2 translate-y-1/2 rounded-full opacity-60 blur-3xl"
        style={{
          backgroundImage:
            'radial-gradient(circle, color-mix(in oklab, var(--live) 35%, transparent), transparent 70%)',
        }}
      />
    </>
  );
}

function GrainBackground() {
  return (
    <>
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 0%, color-mix(in oklab, var(--live) 9%, transparent), transparent 58%)',
        }}
      />
      <Full
        className="pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay"
        style={{ backgroundImage: GRAIN_TEXTURE, backgroundSize: '160px 160px' }}
      />
      <Full
        style={{
          backgroundImage:
            'radial-gradient(ellipse at center, transparent 50%, var(--background) 110%)',
        }}
      />
    </>
  );
}
