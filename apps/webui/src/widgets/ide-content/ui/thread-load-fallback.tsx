import { Button } from '@/shared/ui/button';

export function ThreadLoadFallback({
  isMissing,
  isError,
  error,
  onRetry,
}: {
  isMissing: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (isMissing) {
    return (
      <div
        className="flex flex-1 items-center justify-center text-muted-foreground text-sm"
        data-testid="ide-thread-missing"
      >
        Thread not found
      </div>
    );
  }
  if (isError) {
    const message =
      error instanceof Error && error.message ? error.message : 'Failed to load thread';
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center text-muted-foreground text-sm"
        data-testid="ide-thread-error"
      >
        <p>{message}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          data-testid="ide-thread-retry"
        >
          Retry
        </Button>
      </div>
    );
  }
  return (
    <div
      className="flex flex-1 items-center justify-center text-muted-foreground text-sm"
      data-testid="ide-thread-loading"
    >
      Loading…
    </div>
  );
}
