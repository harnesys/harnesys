import { z } from 'zod';

export type EntityColorName =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'magenta'
  | 'cyan'
  | 'pink'
  | 'azure';

export const EntityColorSchema = z.enum([
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'magenta',
  'cyan',
  'pink',
  'azure',
]);

export const ENTITY_COLOR_NAMES: readonly EntityColorName[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'magenta',
  'cyan',
  'pink',
  'azure',
];

export const ENTITY_COLOR_HEX: Record<EntityColorName, string> = {
  red: '#ef4444',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#22c55e',
  blue: '#3b82f6',
  purple: '#a855f7',
  magenta: '#d946ef',
  cyan: '#06b6d4',
  pink: '#ec4899',
  azure: '#38bdf8',
};

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const HexColorSchema = z.string().regex(HEX_COLOR_PATTERN, 'expected #rrggbb');

export const EntityColorOrHexSchema = EntityColorSchema.or(HexColorSchema);

export type EntityColorOrHex = z.infer<typeof EntityColorOrHexSchema>;
