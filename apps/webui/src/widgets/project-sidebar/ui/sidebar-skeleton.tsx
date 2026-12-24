import { Skeleton } from '@/shared/ui/skeleton';

export function SidebarSkeleton({ rows = 2, testId }: { rows?: number; testId?: string }) {
  return (
    <div className="flex flex-col gap-1 px-1" data-testid={testId}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-9 w-full" />
      ))}
    </div>
  );
}
