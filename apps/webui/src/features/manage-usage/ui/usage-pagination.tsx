import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { USAGE_PAGE_SIZE_OPTIONS, usagePageCount, usagePageItems } from '../model/usage-pagination';

const PAGE_SIZE_OPTIONS = USAGE_PAGE_SIZE_OPTIONS.map((size) => ({
  value: String(size),
  label: `${size} rows`,
}));

export function UsagePagination({
  offset,
  total,
  pageSize,
  onOffset,
  onPageSize,
}: {
  offset: number;
  total: number;
  pageSize: number;
  onOffset: (offset: number) => void;
  onPageSize: (pageSize: number) => void;
}) {
  const pageCount = usagePageCount(total, pageSize);
  const page = Math.min(pageCount, Math.max(1, Math.floor(offset / pageSize) + 1));
  const first = total === 0 ? 0 : Math.min(total, offset + 1);
  const last = Math.min(offset + pageSize, total);
  const goToPage = (target: number) => {
    const clamped = Math.min(pageCount, Math.max(1, target));
    onOffset((clamped - 1) * pageSize);
  };
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2"
      data-testid="usage-pagination"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-xs tabular-nums">
          Showing {first}–{last} of {total}
        </span>
        <Select
          items={PAGE_SIZE_OPTIONS}
          value={String(pageSize)}
          onValueChange={(next) => {
            const found = USAGE_PAGE_SIZE_OPTIONS.find((size) => String(size) === next);
            if (found !== undefined) {
              onPageSize(found);
            }
          }}
        >
          <SelectTrigger size="sm" aria-label="Rows per page" data-testid="usage-page-size">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="First page"
          disabled={page === 1}
          onClick={() => goToPage(1)}
          data-testid="usage-page-first"
        >
          <ChevronsLeftIcon />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => goToPage(page - 1)}
          data-testid="usage-page-prev"
        >
          <ChevronLeftIcon />
        </Button>
        {usagePageItems(page, pageCount).map((item) =>
          item.kind === 'gap' ? (
            <span key={item.side} className="px-1 text-muted-foreground text-xs">
              …
            </span>
          ) : (
            <Button
              key={item.page}
              type="button"
              size="icon-sm"
              variant={item.page === page ? 'default' : 'outline'}
              aria-current={item.page === page ? 'page' : undefined}
              data-testid={`usage-page-${item.page}`}
              onClick={() => goToPage(item.page)}
            >
              {item.page}
            </Button>
          ),
        )}
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Next page"
          disabled={page === pageCount}
          onClick={() => goToPage(page + 1)}
          data-testid="usage-page-next"
        >
          <ChevronRightIcon />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Last page"
          disabled={page === pageCount}
          onClick={() => goToPage(pageCount)}
          data-testid="usage-page-last"
        >
          <ChevronsRightIcon />
        </Button>
      </div>
    </div>
  );
}
