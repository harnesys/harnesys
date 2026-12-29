import {
  type Context,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  APPEARANCE_STORAGE_KEY,
  type AppearanceSettings,
  DEFAULT_APPEARANCE,
  DEFAULT_UI_FOLDER_COLOR,
  loadAppearance,
  saveAppearance,
  type UiAccent,
  type UiBackground,
  type UiScale,
  type UiSidebarLayout,
  type UiTheme,
} from '@/shared/lib/appearance';
import { isEntityColorName } from '@/shared/lib/entity-colors';
import { useShortcut } from '@/shared/services/shortcuts';

type ResolvedTheme = 'dark' | 'light';

interface ThemeProviderState {
  theme: UiTheme;
  setTheme: (theme: UiTheme) => void;
  scale: UiScale;
  setScale: (scale: UiScale) => void;
  accent: UiAccent;
  setAccent: (accent: UiAccent) => void;
  folderColor: UiAccent;
  setFolderColor: (folderColor: UiAccent) => void;
  sidebarLayout: UiSidebarLayout;
  setSidebarLayout: (layout: UiSidebarLayout) => void;
  background: UiBackground;
  setBackground: (background: UiBackground) => void;
  modalBackdropBlur: boolean;
  setModalBackdropBlur: (enabled: boolean) => void;
}

const COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)';
// Keep one context object across Vite HMR module re-evaluations: otherwise a
// hot-updated consumer can look up a different context than the mounted provider.
const themeGlobal = globalThis as typeof globalThis & {
  __harnesysThemeProviderContext?: Context<ThemeProviderState | undefined>;
};
if (!themeGlobal.__harnesysThemeProviderContext) {
  themeGlobal.__harnesysThemeProviderContext = createContext<ThemeProviderState | undefined>(
    undefined,
  );
}
const ThemeProviderContext = themeGlobal.__harnesysThemeProviderContext;

function getSystemTheme(): ResolvedTheme {
  if (window.matchMedia(COLOR_SCHEME_QUERY).matches) {
    return 'dark';
  }
  return 'light';
}

function disableTransitionsTemporarily() {
  const style = document.createElement('style');
  style.appendChild(
    document.createTextNode(
      '*,*::before,*::after{-webkit-transition:none!important;transition:none!important}',
    ),
  );
  document.head.appendChild(style);
  return () => {
    window.getComputedStyle(document.body);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        style.remove();
      });
    });
  };
}

function persist(next: AppearanceSettings) {
  saveAppearance(next);
}

const ACCENT_VARS = ['--live', '--ring', '--sidebar-ring', '--chart-1', '--chart-5'] as const;

function applyAccent(root: HTMLElement, accent: UiAccent) {
  for (const name of ACCENT_VARS) {
    root.style.removeProperty(name);
  }
  if (isEntityColorName(accent)) {
    root.dataset.accent = accent;
    return;
  }
  root.dataset.accent = 'custom';
  root.style.setProperty('--live', accent);
  root.style.setProperty('--ring', accent);
  root.style.setProperty('--sidebar-ring', accent);
  root.style.setProperty('--chart-1', accent);
  root.style.setProperty('--chart-5', `color-mix(in oklab, ${accent} 70%, white)`);
}

const FOLDER_COLOR_VARS = [
  '--folder-top',
  '--folder-mid',
  '--folder-bottom',
  '--folder-back-top',
  '--folder-back-bottom',
  '--folder-front-top',
  '--folder-front-mid',
  '--folder-front-bottom',
  '--folder-hollow',
] as const;

function applyFolderColor(root: HTMLElement, folderColor: UiAccent) {
  for (const name of FOLDER_COLOR_VARS) {
    root.style.removeProperty(name);
  }
  if (folderColor === DEFAULT_UI_FOLDER_COLOR) {
    return;
  }
  // Mute arbitrary picks toward a neutral mid-gray so bright/saturated colors
  // land in the same calm tonal range as the default amber.
  const muted = `color-mix(in oklab, ${folderColor} 65%, #6f6f6f)`;
  const mix = (ratio: number, target: string) =>
    `color-mix(in oklab, ${muted} ${ratio}%, ${target})`;
  root.style.setProperty('--folder-top', mix(86, 'white'));
  root.style.setProperty('--folder-mid', muted);
  root.style.setProperty('--folder-bottom', mix(82, 'black'));
  root.style.setProperty('--folder-back-top', mix(85, 'black'));
  root.style.setProperty('--folder-back-bottom', mix(70, 'black'));
  root.style.setProperty('--folder-front-top', mix(86, 'white'));
  root.style.setProperty('--folder-front-mid', muted);
  root.style.setProperty('--folder-front-bottom', mix(84, 'black'));
  root.style.setProperty('--folder-hollow', mix(24, 'black'));
}

export function ThemeProvider({
  children,
  defaultTheme = DEFAULT_APPEARANCE.theme,
  disableTransitionOnChange = true,
}: {
  children: ReactNode;
  defaultTheme?: UiTheme;
  disableTransitionOnChange?: boolean;
}) {
  const [settings, setSettings] = useState<AppearanceSettings>(() => {
    const loaded = loadAppearance();
    if (loaded.theme === DEFAULT_APPEARANCE.theme && defaultTheme !== DEFAULT_APPEARANCE.theme) {
      const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
      if (!raw) {
        return { ...DEFAULT_APPEARANCE, theme: defaultTheme };
      }
    }
    return loaded;
  });

  const patch = useCallback((partial: Partial<AppearanceSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...partial };
      persist(next);
      return next;
    });
  }, []);

  const setTheme = useCallback((theme: UiTheme) => patch({ theme }), [patch]);
  const setScale = useCallback((scale: UiScale) => patch({ scale }), [patch]);
  const setAccent = useCallback((accent: UiAccent) => patch({ accent }), [patch]);
  const setFolderColor = useCallback((folderColor: UiAccent) => patch({ folderColor }), [patch]);
  const setSidebarLayout = useCallback(
    (sidebarLayout: UiSidebarLayout) => patch({ sidebarLayout }),
    [patch],
  );
  const setBackground = useCallback((background: UiBackground) => patch({ background }), [patch]);
  const setModalBackdropBlur = useCallback(
    (modalBackdropBlur: boolean) => patch({ modalBackdropBlur }),
    [patch],
  );
  const applyTheme = useCallback(
    (nextTheme: UiTheme) => {
      const root = document.documentElement;
      const resolvedTheme = nextTheme === 'system' ? getSystemTheme() : nextTheme;
      const restoreTransitions = disableTransitionOnChange ? disableTransitionsTemporarily() : null;
      root.classList.remove('light', 'dark');
      root.classList.add(resolvedTheme);
      const themeColor = document.querySelector('meta[name="theme-color"]');
      if (themeColor) {
        themeColor.setAttribute('content', resolvedTheme === 'dark' ? '#0f1114' : '#f4f5f6');
      }
      if (restoreTransitions) {
        restoreTransitions();
      }
    },
    [disableTransitionOnChange],
  );

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.scale = settings.scale;
    root.dataset.background = settings.background;
    root.dataset.modalBackdropBlur = settings.modalBackdropBlur ? 'on' : 'off';
    applyAccent(root, settings.accent);
    applyFolderColor(root, settings.folderColor);
  }, [
    settings.scale,
    settings.accent,
    settings.folderColor,
    settings.background,
    settings.modalBackdropBlur,
  ]);

  useEffect(() => {
    applyTheme(settings.theme);
    if (settings.theme !== 'system') {
      return undefined;
    }
    const mediaQuery = window.matchMedia(COLOR_SCHEME_QUERY);
    const handleChange = () => {
      applyTheme('system');
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, [settings.theme, applyTheme]);

  useShortcut('theme.toggle', () => {
    setSettings((current) => {
      let nextTheme: 'light' | 'dark';
      if (current.theme === 'dark') {
        nextTheme = 'light';
      } else if (current.theme === 'light') {
        nextTheme = 'dark';
      } else if (getSystemTheme() === 'dark') {
        nextTheme = 'light';
      } else {
        nextTheme = 'dark';
      }
      const next = { ...current, theme: nextTheme };
      persist(next);
      return next;
    });
  });

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || event.key !== APPEARANCE_STORAGE_KEY) {
        return;
      }
      setSettings(loadAppearance());
    };
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const value = useMemo(
    () => ({
      theme: settings.theme,
      setTheme,
      scale: settings.scale,
      setScale,
      accent: settings.accent,
      setAccent,
      folderColor: settings.folderColor,
      setFolderColor,
      sidebarLayout: settings.sidebarLayout,
      setSidebarLayout,
      background: settings.background,
      setBackground,
      modalBackdropBlur: settings.modalBackdropBlur,
      setModalBackdropBlur,
    }),
    [
      settings.theme,
      settings.scale,
      settings.accent,
      settings.folderColor,
      settings.sidebarLayout,
      settings.background,
      settings.modalBackdropBlur,
      setTheme,
      setScale,
      setAccent,
      setFolderColor,
      setSidebarLayout,
      setBackground,
      setModalBackdropBlur,
    ],
  );

  return <ThemeProviderContext.Provider value={value}>{children}</ThemeProviderContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeProviderContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
