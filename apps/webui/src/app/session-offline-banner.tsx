import { Button } from '@/shared/ui/button';

export function SessionOfflineBanner({
  onRetry,
  onSignInAgain,
}: {
  onRetry: () => void;
  onSignInAgain: () => void;
}) {
  return (
    <div
      className="flex h-svh w-full flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground"
      role="alert"
      data-testid="session-offline-banner"
    >
      <div className="flex max-w-sm flex-col gap-1.5">
        <p className="font-medium text-base">Connection unavailable</p>
        <p className="text-muted-foreground text-sm">
          Could not reach the Harnesys server to verify your session. Your session has been
          preserved — retry once the connection is back.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" onClick={onRetry} data-testid="session-offline-retry">
          Retry
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onSignInAgain}
          data-testid="session-offline-sign-in"
        >
          Sign in again
        </Button>
      </div>
    </div>
  );
}
