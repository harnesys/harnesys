import { LockIcon, SearchXIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/empty';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Spinner } from '@/shared/ui/spinner';

export function RunLoadingState({ label = 'Loading run…' }: { label?: string }) {
  return (
    <div
      className="flex flex-1 items-center justify-center gap-2 p-6 text-muted-foreground text-sm"
      data-testid="workflow-run-loading"
    >
      <Spinner className="size-4" />
      <span>{label}</span>
    </div>
  );
}

export function RunErrorState({
  title = 'Could not load the run',
  message,
  testId = 'workflow-run-error',
  onRetry,
}: {
  title?: string;
  message: string;
  testId?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-6" data-testid={testId}>
      <div className="flex max-w-md flex-col gap-2">
        <ErrorNotice title={title} message={message} />
        {onRetry === undefined ? null : (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}

export function RunForbiddenState({ message }: { message?: string }) {
  return (
    <div
      className="flex flex-1 items-center justify-center p-6"
      data-testid="workflow-run-forbidden"
    >
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LockIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Access denied</EmptyTitle>
          <EmptyDescription>
            {message ?? 'You do not have permission to view this workflow run.'}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}

export function RunNotFoundState() {
  return (
    <div
      className="flex flex-1 items-center justify-center p-6"
      data-testid="workflow-run-not-found"
    >
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Run not found</EmptyTitle>
          <EmptyDescription>The workflow run does not exist or was removed.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}

export function RunEmptyState({
  title,
  description,
  action,
  testId = 'workflow-run-empty',
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <Empty className="flex-1" data-testid={testId}>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description === undefined ? null : <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action === undefined ? null : <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
