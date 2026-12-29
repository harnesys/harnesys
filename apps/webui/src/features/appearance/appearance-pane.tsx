import { CheckIcon, LaptopIcon, type LucideIcon, MoonIcon, SunIcon } from 'lucide-react';
import {
  DEFAULT_UI_FOLDER_COLOR,
  isUiAccent,
  isUiScale,
  UI_SCALE_LABELS,
  UI_SCALES,
  type UiTheme,
} from '@/shared/lib/appearance';
import { cn } from '@/shared/lib/utils';
import { ColorPicker } from '@/shared/ui/color-picker';
import {
  SettingsField,
  SettingsOptionGrid,
  SettingsSection,
  SettingsToggle,
} from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { useTheme } from '@/shared/ui/theme-provider';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { BackgroundPicker } from './background-picker';
import { SidebarLayoutPicker } from './sidebar-layout-picker';

const THEME_CHOICES: {
  value: UiTheme;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'system', label: 'System', icon: LaptopIcon },
];

export function AppearancePane() {
  const {
    theme,
    setTheme,
    scale,
    setScale,
    accent,
    setAccent,
    folderColor,
    setFolderColor,
    modalBackdropBlur,
    setModalBackdropBlur,
  } = useTheme();

  return (
    <div className="flex w-full flex-col gap-6" data-testid="appearance-pane">
      <SettingsPageHead
        title="Appearance"
        description="Theme, background, sidebar layout, accent, and text size for the whole app on this machine."
      />
      <div className="grid min-w-0 gap-6 md:grid-cols-2">
        <SettingsSection
          label="Theme"
          description="Follow the system or pick one."
          testId="theme-select"
          className="flex-1"
        >
          <SettingsOptionGrid columns={3} className="flex-1 auto-rows-fr">
            {THEME_CHOICES.map(({ value, label, icon: Icon }) => {
              const selected = theme === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`theme-${value}`}
                  onClick={() => setTheme(value)}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-lg border bg-transparent p-1.5 text-left outline-none transition-colors',
                    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                    selected ? 'border-live' : 'border-border hover:border-foreground/25',
                  )}
                >
                  <span className="relative block min-h-16 w-full flex-1 overflow-hidden rounded-md border border-border">
                    <ThemePreview choice={value} />
                  </span>
                  <span className="flex w-full items-center gap-1.5 px-0.5 text-sm">
                    <Icon className="size-3.5 text-muted-foreground" />
                    {label}
                    {selected ? <CheckIcon className="ml-auto size-3.5 text-live" /> : null}
                  </span>
                </button>
              );
            })}
          </SettingsOptionGrid>
        </SettingsSection>

        <SettingsSection
          label="Sidebar"
          description="How navigation is arranged while you work."
          testId="sidebar-layout-select"
          className="flex-1"
        >
          <SidebarLayoutPicker />
        </SettingsSection>
      </div>

      <SettingsSection
        label="Background"
        description="Backdrop behind empty screens, onboarding, and home surfaces."
        testId="background-section"
      >
        <BackgroundPicker />
      </SettingsSection>

      <SettingsSection
        label="Interface"
        description="Accent and text size for the whole app."
        testId="interface-select"
      >
        <SettingsField
          label="Accent"
          description="Highlight color for live state, focus rings, and charts."
          testId="accent-select"
        >
          <ColorPicker
            size="lg"
            value={accent}
            testIdPrefix="accent"
            allowCustom
            onChange={(next) => {
              if (next !== null && isUiAccent(next)) {
                setAccent(next);
              }
            }}
          />
        </SettingsField>
        <SettingsField
          label="Folder color"
          description={
            <>
              Color used for folder icons in file trees. Defaults to warm amber.
              {folderColor !== DEFAULT_UI_FOLDER_COLOR ? (
                <>
                  {' '}
                  <button
                    type="button"
                    className="text-live underline underline-offset-2 hover:no-underline"
                    data-testid="folder-color-reset"
                    onClick={() => setFolderColor(DEFAULT_UI_FOLDER_COLOR)}
                  >
                    Reset to default
                  </button>
                </>
              ) : null}
            </>
          }
          testId="folder-color-select"
        >
          <ColorPicker
            size="lg"
            value={folderColor}
            testIdPrefix="folder-color"
            allowCustom
            onChange={(next) => {
              if (next !== null && isUiAccent(next)) {
                setFolderColor(next);
              }
            }}
          />
        </SettingsField>
        <SettingsField label="Scale" description="Overall UI text size." testId="scale-select">
          <ToggleGroup
            aria-label="Scale"
            variant="segment"
            value={[scale]}
            onValueChange={(value) => {
              const next = value[0];
              if (next && isUiScale(next)) {
                setScale(next);
              }
            }}
          >
            {UI_SCALES.map((item) => (
              <ToggleGroupItem key={item} value={item}>
                {UI_SCALE_LABELS[item]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsField>
        <SettingsToggle
          label="Blur modal backgrounds"
          description="Frosted glass effect behind dialogs and sheets. Turn off to save GPU on slower machines."
          checked={modalBackdropBlur}
          onCheckedChange={setModalBackdropBlur}
          id="modal-backdrop-blur"
          testId="modal-backdrop-blur-toggle"
        />
      </SettingsSection>
    </div>
  );
}

function ThemePreview({ choice }: { choice: UiTheme }) {
  if (choice === 'system') {
    return (
      <span className="absolute inset-0 flex">
        <span className="relative flex-1">
          <MiniWindow variant="light" />
        </span>
        <span className="relative flex-1">
          <MiniWindow variant="dark" />
        </span>
      </span>
    );
  }
  return <MiniWindow variant={choice} />;
}

function MiniWindow({ variant }: { variant: 'dark' | 'light' }) {
  const palette =
    variant === 'dark'
      ? { shell: 'bg-[#0f1114]', side: 'bg-[#16191d]', line: 'bg-[#2a2f36]' }
      : { shell: 'bg-[#f4f5f6]', side: 'bg-[#eeeff1]', line: 'bg-[#d9dce0]' };
  return (
    <span className={cn('absolute inset-0 flex', palette.shell)}>
      <span className={cn('w-1/3 shrink-0', palette.side)} />
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span className={cn('h-1 w-3/4 rounded-full', palette.line)} />
        <span className={cn('h-1 w-1/2 rounded-full', palette.line)} />
        <span className="mt-auto h-1 w-2/3 rounded-full bg-live/80" />
      </span>
    </span>
  );
}
