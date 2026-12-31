import { Fragment } from 'react';
import { cn } from '@/shared/lib/utils';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/shared/ui/breadcrumb';
import { Button } from '@/shared/ui/button';
import type { WorkflowDrillCrumb, WorkflowDrillStep } from '../model/graph-types';

export interface WorkflowBreadcrumbsProps {
  crumbs: readonly WorkflowDrillCrumb[];
  onNavigate?: (path: readonly WorkflowDrillStep[]) => void;
  className?: string;
  testId?: string;
}

export function WorkflowBreadcrumbs({
  crumbs,
  onNavigate,
  className,
  testId,
}: WorkflowBreadcrumbsProps) {
  if (crumbs.length === 0) {
    return null;
  }
  return (
    <Breadcrumb aria-label="Workflow drill path" className={cn('min-w-0', className)}>
      <BreadcrumbList
        className="flex-nowrap gap-1 text-xs"
        data-testid={testId ?? 'workflow-breadcrumbs'}
      >
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <Fragment key={crumb.key}>
              <BreadcrumbItem className="min-w-0">
                {last ? (
                  <BreadcrumbPage
                    className="max-w-56 truncate text-[color:var(--live)] text-xs"
                    aria-current="page"
                  >
                    {crumb.label}
                  </BreadcrumbPage>
                ) : (
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="h-auto max-w-48 truncate px-0 text-[color:var(--live)] text-xs hover:text-[color:var(--live)]/80"
                    disabled={onNavigate === undefined}
                    onClick={() => onNavigate?.(crumb.path)}
                    data-testid={`workflow-breadcrumb-${index}`}
                  >
                    {crumb.label}
                  </Button>
                )}
              </BreadcrumbItem>
              {last ? null : (
                <BreadcrumbSeparator>
                  <span aria-hidden="true" className="text-muted-foreground/60">
                    /
                  </span>
                </BreadcrumbSeparator>
              )}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
