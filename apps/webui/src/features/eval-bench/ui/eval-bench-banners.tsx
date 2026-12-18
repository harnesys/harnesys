import { Button } from '@/shared/ui/button';

export function EvalBenchBanners({
  refreshError,
  protocolError,
  streamError,
  onRefresh,
}: {
  refreshError: Error | null;
  protocolError: boolean;
  streamError: boolean;
  onRefresh: () => void;
}) {
  return (
    <>
      {refreshError ? (
        <div className="flex shrink-0 items-center gap-2 border-b bg-destructive/5 px-4 py-1.5 text-destructive text-xs">
          <span className="min-w-0 flex-1 truncate">
            Could not refresh snapshot: {refreshError.message}
          </span>
          <Button variant="outline" size="xs" onClick={onRefresh}>
            Retry
          </Button>
        </div>
      ) : null}
      {protocolError ? (
        <div
          className="shrink-0 border-b bg-status-warn/10 px-4 py-1.5 text-status-warn text-xs"
          data-testid="eval-stream-protocol-error"
          role="status"
        >
          Live updates received an invalid frame — resynced from the server snapshot.
        </div>
      ) : null}
      {streamError ? (
        <div
          className="shrink-0 border-b bg-status-warn/10 px-4 py-1.5 text-status-warn text-xs"
          data-testid="eval-stream-error"
        >
          Live updates disconnected — reconnecting… The snapshot stays available.
        </div>
      ) : null}
    </>
  );
}
