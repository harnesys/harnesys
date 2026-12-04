import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { SettingsField, SettingsSection, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { isAndroidLike, isIosLike, isSecurePwaContext } from '../model/pwa';
import { usePwaStore } from '../model/pwa.store';

export function InstallPane() {
  const installed = usePwaStore((state) => state.installed);
  const installEvent = usePwaStore((state) => state.installEvent);
  const registration = usePwaStore((state) => state.registration);
  const updateStatus = usePwaStore((state) => state.updateStatus);
  const install = usePwaStore((state) => state.install);
  const checkForUpdate = usePwaStore((state) => state.checkForUpdate);
  const applyUpdate = usePwaStore((state) => state.applyUpdate);
  const secure = isSecurePwaContext();

  return (
    <div className="flex w-full flex-col gap-6" data-testid="install-pane">
      <SettingsPageHead
        title="Install app"
        description="Run Harnesys on this phone, tablet, or desktop as an installed app with its own window and icon."
      />
      <SettingsSection label="This device" description="How this browser runs the Harnesys desk.">
        <SettingsField
          label="Harnesys app"
          description="An installed app opens in its own window with its own icon."
          testId="install-status-app"
        >
          <Badge variant={installed ? 'secondary' : 'outline'} className="text-xs">
            {installed ? 'Installed' : 'Browser tab'}
          </Badge>
        </SettingsField>
        <SettingsField
          label="Platform"
          description="Installation steps depend on the device."
          testId="install-status-platform"
        >
          <span className="text-muted-foreground text-sm">{platformLabel()}</span>
        </SettingsField>
        <SettingsField
          label="Secure connection"
          description="Browsers only register a service worker and offer installation over HTTPS or localhost."
          testId="install-status-secure"
        >
          <span className="text-muted-foreground text-sm">{secure ? 'HTTPS' : 'Plain HTTP'}</span>
        </SettingsField>
      </SettingsSection>

      <SettingsSection label="Install" description="Add Harnesys to your home screen or app list.">
        <InstallAction
          canPrompt={Boolean(installEvent)}
          installed={installed}
          secure={secure}
          onInstall={() => void install()}
        />
      </SettingsSection>

      <SettingsSection
        label="Updates"
        description="The app shell is cached on this device and updates when a new build ships."
      >
        <UpdateAction
          registration={Boolean(registration)}
          status={updateStatus}
          onCheck={() => void checkForUpdate()}
          onApply={applyUpdate}
        />
      </SettingsSection>
    </div>
  );
}

function InstallAction({
  canPrompt,
  installed,
  secure,
  onInstall,
}: {
  canPrompt: boolean;
  installed: boolean;
  secure: boolean;
  onInstall: () => void;
}) {
  if (installed) {
    return (
      <SettingsWarnBanner title="Harnesys is installed on this device" testId="install-result">
        Launch it from the home screen or the app list. Updates arrive through the browser.
      </SettingsWarnBanner>
    );
  }
  if (!import.meta.env.PROD) {
    return (
      <SettingsWarnBanner title="Disabled in development builds" testId="install-result">
        Service workers and installation work in a production build: run <code>bun run build</code>{' '}
        and serve <code>apps/webui/dist</code> over HTTPS.
      </SettingsWarnBanner>
    );
  }
  if (!secure) {
    return (
      <SettingsWarnBanner title="HTTPS required" testId="install-result">
        Open this host through its HTTPS domain — behind Traefik or another TLS terminator — and
        reload. Plain HTTP keeps the service worker unregistered and the install prompt hidden.
      </SettingsWarnBanner>
    );
  }
  if (canPrompt) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={onInstall} data-testid="install-app">
          Install app
        </Button>
        <span className="text-muted-foreground text-xs">
          The browser asks for confirmation before adding the icon.
        </span>
      </div>
    );
  }
  if (isIosLike()) {
    return (
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm" data-testid="install-result">
        <li>Open this page in Safari.</li>
        <li>Tap Share.</li>
        <li>Choose Add to Home Screen, then Add.</li>
      </ol>
    );
  }
  if (isAndroidLike()) {
    return (
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm" data-testid="install-result">
        <li>Open the browser menu.</li>
        <li>Choose Install app or Add to Home screen.</li>
      </ol>
    );
  }
  return (
    <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm" data-testid="install-result">
      <li>Use the install icon in the address bar, or the browser menu.</li>
      <li>Choose Install Harnesys.</li>
    </ol>
  );
}

function UpdateAction({
  registration,
  status,
  onCheck,
  onApply,
}: {
  registration: boolean;
  status: 'idle' | 'checking' | 'current' | 'available';
  onCheck: () => void;
  onApply: () => void;
}) {
  if (!registration) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="install-update-status">
        The service worker is not active here, so there is no cached shell to update.
      </p>
    );
  }
  if (status === 'available') {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={onApply} data-testid="install-update-apply">
          Reload to update
        </Button>
        <span className="text-muted-foreground text-xs">A newer build is waiting.</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={status === 'checking'}
        onClick={onCheck}
        data-testid="install-update-check"
      >
        {status === 'checking' ? 'Checking…' : 'Check for updates'}
      </Button>
      {status === 'current' ? (
        <span className="text-muted-foreground text-xs" data-testid="install-update-status">
          You are on the latest build.
        </span>
      ) : (
        <span className="text-muted-foreground text-xs" data-testid="install-update-status">
          Updates apply after a reload.
        </span>
      )}
    </div>
  );
}

function platformLabel(): string {
  if (isIosLike()) {
    return 'iOS / iPadOS';
  }
  if (isAndroidLike()) {
    return 'Android';
  }
  return 'Desktop';
}
