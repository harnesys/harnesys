import type { CSSProperties } from 'react';
import type { UiBackground } from '@/shared/lib/appearance';
import {
  BusBackground,
  DieBackground,
  PadsBackground,
  TracesBackground,
} from './app-background-circuits';
import { GradientBackground, HorizonBackground } from './app-background-patterns';
import { MASK_FADE } from './app-background-tokens';

export function AppBackground({ variant }: { variant: UiBackground }) {
  switch (variant) {
    case 'dots':
      return <DotsBackground />;
    case 'void':
      return <VoidBackground />;
    case 'grid':
      return <GridBackground />;
    case 'lattice':
      return <LatticeBackground />;
    case 'horizon':
      return <HorizonBackground />;
    case 'traces':
      return <TracesBackground />;
    case 'bus':
      return <BusBackground />;
    case 'pads':
      return <PadsBackground />;
    case 'die':
      return <DieBackground />;
    case 'gradient':
      return <GradientBackground />;
  }
}

function Layer({ style, className }: { style?: CSSProperties; className?: string }) {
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
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, color-mix(in oklab, var(--live) 5%, transparent), transparent 58%)',
        }}
      />
      <Layer
        className="pointer-events-none absolute inset-0 opacity-[0.022]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, var(--foreground) 1px, transparent 0)',
          backgroundSize: '18px 18px',
          maskImage: MASK_FADE,
          WebkitMaskImage: MASK_FADE,
        }}
      />
    </>
  );
}

function VoidBackground() {
  return (
    <>
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(100% 70% at 50% 0%, color-mix(in oklab, var(--foreground) 3%, transparent), transparent 65%)',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(ellipse at center, transparent 50%, var(--background) 115%)',
        }}
      />
    </>
  );
}

function GridBackground() {
  return (
    <>
      <Layer
        style={{
          backgroundImage: [
            'linear-gradient(to right, color-mix(in oklab, var(--foreground) 1.8%, transparent) 1px, transparent 1px)',
            'linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 1.8%, transparent) 1px, transparent 1px)',
          ].join(','),
          backgroundSize: '24px 24px',
          maskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
        }}
      />
      <Layer
        style={{
          backgroundImage: [
            'linear-gradient(to right, color-mix(in oklab, var(--foreground) 3.5%, transparent) 1px, transparent 1px)',
            'linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 3.5%, transparent) 1px, transparent 1px)',
          ].join(','),
          backgroundSize: '96px 96px',
          maskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, color-mix(in oklab, var(--live) 4%, transparent), transparent 55%)',
        }}
      />
    </>
  );
}

function LatticeBackground() {
  return (
    <>
      <Layer
        style={{
          backgroundImage:
            'repeating-linear-gradient(60deg, transparent 0 41px, color-mix(in oklab, var(--foreground) 2.2%, transparent) 41px 42px)',
          maskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'repeating-linear-gradient(-60deg, transparent 0 41px, color-mix(in oklab, var(--foreground) 2.2%, transparent) 41px 42px)',
          maskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 10%, transparent 68%)',
        }}
      />
      <Layer
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, color-mix(in oklab, var(--live) 3.5%, transparent), transparent 58%)',
        }}
      />
    </>
  );
}
