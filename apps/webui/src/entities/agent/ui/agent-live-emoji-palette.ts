import type { CSSProperties } from 'react';

export const AGENT_MASCOT_COLOR_HEX: Record<string, string> = {
  red: '#f87171',
  orange: '#fb923c',
  yellow: '#facc15',
  green: '#4ade80',
  blue: '#60a5fa',
  purple: '#c084fc',
  magenta: '#e879f9',
  cyan: '#22d3ee',
  pink: '#f472b6',
};

const FALLBACK_COLOR = '#94a3b8';

function parseHex(value: string): [number, number, number] | null {
  const raw = value.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$/.test(raw)) {
    return null;
  }
  const expanded =
    raw.length === 3
      ? raw
          .split('')
          .map((char) => char + char)
          .join('')
      : raw.slice(0, 6);
  return [
    Number.parseInt(expanded.slice(0, 2), 16),
    Number.parseInt(expanded.slice(2, 4), 16),
    Number.parseInt(expanded.slice(4, 6), 16),
  ];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((channel) =>
      Math.max(0, Math.min(255, Math.round(channel)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

function mix(a: string, b: string, t: number): string {
  const from = parseHex(a) ?? [0, 0, 0];
  const to = parseHex(b) ?? [0, 0, 0];
  return toHex([
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ]);
}

function baseColor(color: string | null): string {
  if (color === null) {
    return FALLBACK_COLOR;
  }
  const named = AGENT_MASCOT_COLOR_HEX[color];
  if (named !== undefined) {
    return named;
  }
  return parseHex(color) !== null ? toHex(parseHex(color) ?? [0, 0, 0]) : FALLBACK_COLOR;
}

/**
 * Concrete hex palette for a glossy pack mascot. Computed in JS and passed as
 * inline custom properties so SVG gradient stops and fills never depend on
 * `color-mix(currentColor …)` support inside referenced SVG elements.
 */
export function packMascotPaletteStyle(color: string | null): CSSProperties {
  const base = baseColor(color);
  return {
    '--pack-base': base,
    '--pack-hi': mix(base, '#ffffff', 0.78),
    '--pack-soft': mix(base, '#ffffff', 0.62),
    '--pack-light': mix(base, '#ffffff', 0.2),
    '--pack-mid': mix(base, '#000000', 0.12),
    '--pack-shadow': mix(base, '#03121e', 0.42),
    '--pack-deep': mix(base, '#010a14', 0.74),
    '--pack-edge': mix(base, '#ffffff', 0.45),
    '--pack-edge-2': mix(base, '#ffffff', 0.41),
    '--pack-edge-dim': mix(base, '#ffffff', 0.32),
    '--pack-outline': mix(base, '#010b14', 0.64),
    '--pack-shell-hi': mix(base, '#ffffff', 0.8),
    '--pack-shell-gloss': mix(base, '#ffffff', 0.87),
    '--pack-shell-shadow': mix('#83b8c8', base, 0.38),
    '--pack-shell-deep': mix('#164a62', base, 0.38),
    '--pack-visor-stroke': mix('#32677b', base, 0.3),
    '--pack-visor-stroke-2': mix('#3b7187', base, 0.3),
    '--pack-shadow-line': mix('#5d8799', base, 0.3),
    '--pack-shadow-line-2': mix('#5e8a9a', base, 0.3),
  } as CSSProperties;
}
