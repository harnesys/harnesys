import type { UiTheme } from '@/shared/lib/appearance';
import { useTheme } from '@/shared/ui/theme-provider';

const PREVIEW_THEME_QUERY_PARAM = '__preview_theme';
const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export type PreviewTheme = 'dark' | 'light';

function resolvePreviewTheme(theme: UiTheme): PreviewTheme {
  if (theme !== 'system') {
    return theme;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
  }
  return document.documentElement.classList.contains('light') ? 'light' : 'dark';
}

export function usePreviewTheme(): PreviewTheme {
  const { theme } = useTheme();
  return resolvePreviewTheme(theme);
}

export function withPreviewTheme(src: string, theme: PreviewTheme): string {
  try {
    const url = new URL(src, window.location.href);
    url.searchParams.set(PREVIEW_THEME_QUERY_PARAM, theme);
    return url.toString();
  } catch {
    return src;
  }
}
