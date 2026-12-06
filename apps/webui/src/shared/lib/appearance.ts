import { type EntityColorOrHex, EntityColorOrHexSchema } from '@harnesys/contracts';

export const APPEARANCE_STORAGE_KEY = 'harnesys.appearance';

export const UI_SCALES = ['small', 'middle', 'large', 'extra'] as const;
export type UiScale = (typeof UI_SCALES)[number];
export const DEFAULT_UI_SCALE: UiScale = 'middle';
export const UI_SCALE_LABELS: Record<UiScale, string> = {
  small: 'Small',
  middle: 'Middle',
  large: 'Large',
  extra: 'Extra',
};

export type UiAccent = EntityColorOrHex;
export const DEFAULT_UI_ACCENT: UiAccent = 'orange';

export const UI_THEMES = ['system', 'light', 'dark'] as const;
export type UiTheme = (typeof UI_THEMES)[number];
export const DEFAULT_UI_THEME: UiTheme = 'dark';

export const UI_SIDEBAR_LAYOUTS = ['compact', 'labeled'] as const;
export type UiSidebarLayout = (typeof UI_SIDEBAR_LAYOUTS)[number];
export const DEFAULT_UI_SIDEBAR_LAYOUT: UiSidebarLayout = 'compact';
export const UI_SIDEBAR_LAYOUT_LABELS: Record<UiSidebarLayout, string> = {
  compact: 'Compact',
  labeled: 'Labeled',
};
const LEGACY_SIDEBAR_LAYOUTS: Record<string, UiSidebarLayout> = {
  rail: 'compact',
  classic: 'compact',
};

export interface AppearanceSettings {
  theme: UiTheme;
  scale: UiScale;
  accent: UiAccent;
  sidebarLayout: UiSidebarLayout;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: DEFAULT_UI_THEME,
  scale: DEFAULT_UI_SCALE,
  accent: DEFAULT_UI_ACCENT,
  sidebarLayout: DEFAULT_UI_SIDEBAR_LAYOUT,
};

export function isUiScale(value: string | null | undefined): value is UiScale {
  return value !== null && value !== undefined && (UI_SCALES as readonly string[]).includes(value);
}

export function isUiAccent(value: string | null | undefined): value is UiAccent {
  return EntityColorOrHexSchema.safeParse(value).success;
}

export function isUiTheme(value: string | null | undefined): value is UiTheme {
  return value !== null && value !== undefined && (UI_THEMES as readonly string[]).includes(value);
}

export function isUiSidebarLayout(value: string | null | undefined): value is UiSidebarLayout {
  return (
    value !== null &&
    value !== undefined &&
    (UI_SIDEBAR_LAYOUTS as readonly string[]).includes(value)
  );
}

function resolveSidebarLayout(value: string | null): UiSidebarLayout {
  if (isUiSidebarLayout(value)) {
    return value;
  }
  return value
    ? (LEGACY_SIDEBAR_LAYOUTS[value] ?? DEFAULT_UI_SIDEBAR_LAYOUT)
    : DEFAULT_UI_SIDEBAR_LAYOUT;
}

export function loadAppearance(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_APPEARANCE };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_APPEARANCE };
    }
    const record = parsed as Record<string, unknown>;
    const theme = typeof record.theme === 'string' ? record.theme : null;
    const scale = typeof record.scale === 'string' ? record.scale : null;
    const accent = typeof record.accent === 'string' ? record.accent : null;
    const sidebarLayout = typeof record.sidebarLayout === 'string' ? record.sidebarLayout : null;
    return {
      theme: isUiTheme(theme) ? theme : DEFAULT_UI_THEME,
      scale: isUiScale(scale) ? scale : DEFAULT_UI_SCALE,
      accent: isUiAccent(accent) ? accent : DEFAULT_UI_ACCENT,
      sidebarLayout: resolveSidebarLayout(sidebarLayout),
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(settings: AppearanceSettings): void {
  localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
}
