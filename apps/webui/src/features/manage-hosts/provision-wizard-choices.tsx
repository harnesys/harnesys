import type { HostDownloadMode, HostFleetConnectivity } from '@harnesys/contracts';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { SettingsWarnBanner } from '@/shared/ui/settings-kit';

interface ConnectivityStepProps {
  connectivity: HostFleetConnectivity;
  relayReachable: boolean;
  relayUrl: string;
  relayPlaceholder: string;
  tunnelPort: string;
  suggestedPort: number | null;
  onConnectivityChange: (value: HostFleetConnectivity) => void;
  onRelayUrlChange: (value: string) => void;
  onTunnelPortChange: (value: string) => void;
}

export function ConnectivityStep({
  connectivity,
  relayReachable,
  relayUrl,
  relayPlaceholder,
  tunnelPort,
  suggestedPort,
  onConnectivityChange,
  onRelayUrlChange,
  onTunnelPortChange,
}: ConnectivityStepProps) {
  return (
    <div className="flex flex-col gap-4" data-testid="provision-connectivity">
      <div className="flex flex-col gap-0.5">
        <p className="font-medium text-sm">Connectivity</p>
        <p className="text-muted-foreground text-xs">
          How the worker reaches the relay after the service starts.
        </p>
      </div>

      <RadioGroup
        value={connectivity}
        onValueChange={(value) => {
          onConnectivityChange(value === 'tunnel' ? 'tunnel' : 'direct');
        }}
        data-testid="provision-connectivity-options"
      >
        <label
          htmlFor="provision-connectivity-direct"
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
        >
          <RadioGroupItem id="provision-connectivity-direct" value="direct" className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-sm">Direct</span>
            <span className="text-muted-foreground text-xs">
              The target opens an outbound connection to {relayPlaceholder}. The relay must be
              reachable from the target.
            </span>
          </span>
        </label>
        <label
          htmlFor="provision-connectivity-tunnel"
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
        >
          <RadioGroupItem id="provision-connectivity-tunnel" value="tunnel" className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-sm">Reverse tunnel</span>
            <span className="text-muted-foreground text-xs">
              The relay opens an SSH reverse tunnel to the target. The node is online only while the
              relay runs.
            </span>
          </span>
        </label>
      </RadioGroup>

      {!relayReachable && connectivity === 'direct' ? (
        <SettingsWarnBanner
          title="The target cannot reach the relay"
          testId="provision-direct-warning"
        >
          The doctor could not reach the relay from this host. Use a reverse tunnel, or check the
          relay URL.
        </SettingsWarnBanner>
      ) : null}

      <div className="flex flex-col gap-3">
        <Field>
          <FieldLabel htmlFor="provision-relay-url">Relay URL override</FieldLabel>
          <Input
            id="provision-relay-url"
            value={relayUrl}
            placeholder={relayPlaceholder}
            onChange={(event) => onRelayUrlChange(event.target.value)}
            data-testid="provision-relay-url"
          />
          <FieldDescription>Leave empty to use the relay address shown above.</FieldDescription>
        </Field>

        {connectivity === 'tunnel' ? (
          <Field>
            <FieldLabel htmlFor="provision-tunnel-port">Remote tunnel port</FieldLabel>
            <Input
              id="provision-tunnel-port"
              value={tunnelPort}
              inputMode="numeric"
              placeholder={suggestedPort === null ? 'Auto' : String(suggestedPort)}
              onChange={(event) => onTunnelPortChange(event.target.value)}
              data-testid="provision-tunnel-port"
            />
            <FieldDescription>
              {suggestedPort === null
                ? 'Leave empty to let the relay pick a free port on the target.'
                : `The doctor found port ${suggestedPort} free on the target.`}
            </FieldDescription>
          </Field>
        ) : null}
      </div>
    </div>
  );
}

interface DownloadStepProps {
  downloadMode: HostDownloadMode;
  onDownloadModeChange: (value: HostDownloadMode) => void;
}

export function DownloadStep({ downloadMode, onDownloadModeChange }: DownloadStepProps) {
  return (
    <div className="flex flex-col gap-4" data-testid="provision-download">
      <div className="flex flex-col gap-0.5">
        <p className="font-medium text-sm">Download method</p>
        <p className="text-muted-foreground text-xs">
          How the release binaries reach the target server.
        </p>
      </div>

      <RadioGroup
        value={downloadMode}
        onValueChange={(value) => {
          onDownloadModeChange(value === 'upload' ? 'upload' : 'remote');
        }}
        data-testid="provision-download-options"
      >
        <label
          htmlFor="provision-download-remote"
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
        >
          <RadioGroupItem id="provision-download-remote" value="remote" className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-sm">Download on the remote server</span>
            <span className="text-muted-foreground text-xs">
              The target downloads the release from GitHub during provisioning.
            </span>
          </span>
        </label>
        <label
          htmlFor="provision-download-upload"
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
        >
          <RadioGroupItem id="provision-download-upload" value="upload" className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-sm">Download here, then upload</span>
            <span className="text-muted-foreground text-xs">
              Use this when the server has no internet access. The relay downloads the release and
              uploads it over SSH.
            </span>
          </span>
        </label>
      </RadioGroup>
    </div>
  );
}
