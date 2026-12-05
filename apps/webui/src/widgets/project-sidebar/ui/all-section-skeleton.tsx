import { cn } from '@/shared/lib/utils';
import { Skeleton } from '@/shared/ui/skeleton';

interface SkeletonRowShape {
  id: string;
  titleWidth: string;
  metaWidth: string;
  delay: string;
}

interface SkeletonSectionShape {
  id: string;
  labelWidth: string;
  delay: string;
  rows: readonly SkeletonRowShape[];
}

const SKELETON_SECTIONS: readonly SkeletonSectionShape[] = [
  {
    id: 's1',
    labelWidth: 'w-14',
    delay: '',
    rows: [
      { id: 's1r1', titleWidth: 'w-2/5', metaWidth: 'w-16', delay: '[animation-delay:150ms]' },
      { id: 's1r2', titleWidth: 'w-1/2', metaWidth: 'w-14', delay: '[animation-delay:300ms]' },
    ],
  },
  {
    id: 's2',
    labelWidth: 'w-20',
    delay: '[animation-delay:100ms]',
    rows: [
      { id: 's2r1', titleWidth: 'w-3/5', metaWidth: 'w-14', delay: '[animation-delay:250ms]' },
      { id: 's2r2', titleWidth: 'w-2/5', metaWidth: 'w-16', delay: '[animation-delay:400ms]' },
      { id: 's2r3', titleWidth: 'w-1/2', metaWidth: 'w-12', delay: '[animation-delay:550ms]' },
    ],
  },
];

export function AllSectionSkeleton() {
  return (
    <div className="flex flex-col gap-1 px-1" data-testid="all-loading">
      {SKELETON_SECTIONS.map((section) => (
        <div key={section.id} className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5 px-2 py-1">
            <Skeleton className={cn('size-3.5 rounded-sm', section.delay)} />
            <Skeleton className={cn('h-3 w-3.5 rounded-sm', section.delay)} />
            <Skeleton className={cn('h-3', section.labelWidth, section.delay)} />
          </div>
          {section.rows.map((row) => (
            <div key={row.id} className="flex items-start gap-2.5 rounded-md px-2 py-1.5">
              <Skeleton className={cn('size-7 shrink-0 rounded-lg', row.delay)} />
              <span className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
                <Skeleton className={cn('h-3', row.titleWidth, row.delay)} />
                <Skeleton className={cn('h-2.5 opacity-60', row.metaWidth, row.delay)} />
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
