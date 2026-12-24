interface Hsl {
  h: number;
  s: number;
  l: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    return [212, 120, 58];
  }
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) {
    return { h: 0, s: 0, l: l * 100 };
  }
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) {
    h = ((gn - bn) / d) % 6;
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h *= 60;
  if (h < 0) {
    h += 360;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslToHex({ h, s, l }: Hsl): string {
  const hue = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    [r, g, b] = [c, x, 0];
  } else if (hue < 120) {
    [r, g, b] = [x, c, 0];
  } else if (hue < 180) {
    [r, g, b] = [0, c, x];
  } else if (hue < 240) {
    [r, g, b] = [0, x, c];
  } else if (hue < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }
  const channel = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

export interface OrgBackgroundPalette {
  primary: string;
  secondary: string;
  accent: string;
  neutral: string;
}

/**
 * Builds a soft multi-hue backdrop palette from the organization color while
 * keeping that color as the dominant glow: an analogous cool tone, a muted
 * complementary warm tone and a near-gray tint of the base hue.
 */
export function orgBackgroundPalette(hex: string): OrgBackgroundPalette {
  const [r, g, b] = hexToRgb(hex);
  const base = rgbToHsl(r, g, b);
  return {
    primary: hslToHex(base),
    secondary: hslToHex({
      h: base.h - 42,
      s: Math.max(28, Math.min(58, base.s)),
      l: 48,
    }),
    accent: hslToHex({
      h: base.h + 165,
      s: Math.max(22, Math.min(40, base.s * 0.7)),
      l: 40,
    }),
    neutral: hslToHex({
      h: base.h + 18,
      s: Math.max(8, Math.min(18, base.s * 0.3)),
      l: 52,
    }),
  };
}
