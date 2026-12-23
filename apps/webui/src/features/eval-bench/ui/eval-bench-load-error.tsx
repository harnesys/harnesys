import { FlaskConicalIcon } from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { Button, buttonVariants } from '@/shared/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/empty';

export function BenchLoadError({
  orgId,
  error,
  onRetry,
}: {
  orgId: string;
  error: Error;
  onRetry: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <Empty className="max-w-md border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FlaskConicalIcon />
          </EmptyMedia>
          <EmptyTitle>Could not load eval</EmptyTitle>
          <EmptyDescription>{error.message}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button variant="outline" onClick={onRetry}>
            Retry
          </Button>
          <Link to={studioPath.evals(orgId)} className={buttonVariants({ variant: 'outline' })}>
            Back to Experiments
          </Link>
        </EmptyContent>
      </Empty>
    </div>
  );
}
