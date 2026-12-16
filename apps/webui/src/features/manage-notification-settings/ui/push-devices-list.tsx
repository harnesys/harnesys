import type { PushDevice } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';

function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'Unnamed device';
  }
}

export function PushDevicesList({
  devices,
  localEndpoint,
  pending,
  onRemove,
}: {
  devices: readonly PushDevice[];
  localEndpoint: string | null;
  pending: boolean;
  onRemove: (endpoint: string) => void;
}) {
  if (devices.length === 0) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="push-devices-empty">
        No devices are registered for push notifications yet.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1" data-testid="push-devices-list">
      {devices.map((device) => {
        const isCurrent = localEndpoint !== null && device.endpoint === localEndpoint;
        return (
          <div
            key={device.id}
            className="flex min-w-0 items-center gap-2 rounded-md border border-border/60 px-3 py-2"
            data-testid={`push-device-${device.id}`}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-2">
                <span className="truncate text-sm">
                  {device.deviceLabel ?? endpointHost(device.endpoint)}
                </span>
                {isCurrent ? (
                  <Badge variant="secondary" className="text-[10px]">
                    This device
                  </Badge>
                ) : null}
              </span>
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {endpointHost(device.endpoint)}
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => onRemove(device.endpoint)}
              data-testid={`push-device-remove-${device.id}`}
            >
              Remove
            </Button>
          </div>
        );
      })}
    </div>
  );
}
