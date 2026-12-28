import { Component, type ReactNode } from 'react';
import { isRouteErrorResponse, useNavigate, useParams, useRouteError } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';

export interface SurfaceErrorFallbackProps {
  surface?: string;
  message: string;
  onRetry?: () => void;
  onBackToDesk?: () => void;
  onCloseTab?: () => void;
  testId?: string;
}

export function SurfaceErrorFallback({
  surface = 'This view',
  message,
  onRetry,
  onBackToDesk,
  onCloseTab,
  testId = 'surface-error-boundary',
}: SurfaceErrorFallbackProps) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground"
      role="alert"
      data-testid={testId}
    >
      <div className="flex max-w-md flex-col gap-1.5">
        <p className="font-medium text-sm">{surface} encountered an error</p>
        <p className="break-words text-muted-foreground text-xs">{message}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onRetry ? (
          <Button type="button" size="sm" onClick={onRetry} data-testid="surface-error-retry">
            Retry
          </Button>
        ) : null}
        {onBackToDesk ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBackToDesk}
            data-testid="surface-error-back-to-desk"
          >
            Back to desk
          </Button>
        ) : null}
        {onCloseTab ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCloseTab}
            data-testid="surface-error-close-tab"
          >
            Close tab
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export interface SurfaceErrorBoundaryProps {
  surface?: string;
  /** Changing value resets the captured error without requiring a remount. */
  resetKey?: string | number | null;
  onRetry?: () => void;
  onBackToDesk?: () => void;
  onCloseTab?: () => void;
  testId?: string;
  children: ReactNode;
}

interface SurfaceErrorBoundaryState {
  error: Error | null;
}

export class SurfaceErrorBoundary extends Component<
  SurfaceErrorBoundaryProps,
  SurfaceErrorBoundaryState
> {
  state: SurfaceErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): SurfaceErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidUpdate(prevProps: SurfaceErrorBoundaryProps): void {
    if (this.state.error !== null && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private readonly handleRetry = (): void => {
    this.setState({ error: null });
    this.props.onRetry?.();
  };

  render(): ReactNode {
    const { error } = this.state;
    const { surface, onBackToDesk, onCloseTab, testId, children } = this.props;
    if (error === null) {
      return children;
    }
    return (
      <SurfaceErrorFallback
        surface={surface}
        message={error.message || 'An unexpected rendering error occurred.'}
        onRetry={this.handleRetry}
        onBackToDesk={onBackToDesk}
        onCloseTab={onCloseTab}
        testId={testId}
      />
    );
  }
}

function routeErrorMessage(error: unknown): string {
  if (isRouteErrorResponse(error)) {
    return error.statusText || `HTTP ${String(error.status)}`;
  }
  if (error instanceof Error) {
    return error.message || 'An unexpected application error occurred.';
  }
  if (typeof error === 'string' && error.length > 0) {
    return error;
  }
  return 'An unexpected application error occurred.';
}

export function RouteErrorFallback() {
  const error = useRouteError();
  const navigate = useNavigate();
  const { orgId } = useParams();
  return (
    <div className="flex h-svh w-full flex-col">
      <SurfaceErrorFallback
        surface="Application"
        message={routeErrorMessage(error)}
        onRetry={() => {
          void navigate(0);
        }}
        onBackToDesk={() => {
          void navigate(orgId ? studioPath.desk(orgId) : '/', { replace: true });
        }}
        testId="route-error-boundary"
      />
    </div>
  );
}
