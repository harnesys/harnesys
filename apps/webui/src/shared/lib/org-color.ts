import { ENTITY_COLOR_HEX, ENTITY_COLOR_NAMES, type EntityColorName } from '@harnesys/contracts';
import type { CSSProperties } from 'react';
import {
  entityColorClass,
  entityColorDotStyle,
  entityColorTintClass,
  entityColorTintStyle,
  isCustomColor,
  isEntityColorName,
} from './entity-colors';

export function orgColorName(orgId: string): EntityColorName {
  let hash = 0;
  for (let i = 0; i < orgId.length; i += 1) {
    hash = (hash * 31 + orgId.charCodeAt(i)) >>> 0;
  }
  return ENTITY_COLOR_NAMES[hash % ENTITY_COLOR_NAMES.length] ?? 'red';
}

export function orgColorHex(orgId: string, color?: string | null): string {
  if (color) {
    return ENTITY_COLOR_HEX[color as EntityColorName] ?? color;
  }
  return ENTITY_COLOR_HEX[orgColorName(orgId)];
}

export function orgAvatarTint(
  orgId: string,
  color?: string | null,
): { className: string; style: CSSProperties } {
  if (isCustomColor(color ?? null)) {
    return {
      className: entityColorTintClass(null),
      style: entityColorTintStyle(color ?? null),
    };
  }
  const value = isEntityColorName(color ?? '') ? color : orgColorName(orgId);
  return { className: entityColorTintClass(value ?? null), style: {} };
}

export function orgDotTint(
  orgId: string,
  color?: string | null,
): { className: string; style: CSSProperties } {
  if (isCustomColor(color ?? null)) {
    return {
      className: entityColorClass(null),
      style: entityColorDotStyle(color ?? null),
    };
  }
  const value = isEntityColorName(color ?? '') ? color : orgColorName(orgId);
  return { className: entityColorClass(value ?? null), style: {} };
}
