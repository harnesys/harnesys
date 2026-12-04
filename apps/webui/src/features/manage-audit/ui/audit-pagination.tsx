import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  AUDIT_PAGE_SECTION_JUMP,
  AUDIT_PAGE_SIZE_OPTIONS,
  auditPageItems,
} from '../model/audit-filters';

const PAGE_SIZE_OPTIONS: readonly { value: string; label: string }[] = AUDIT_PAGE_SIZE_OPTIONS.map(
  (size) => ({ value: String(size), label: `${size} rows` }),
);

export function AuditPagination({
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
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pageCount, Math.floor(offset / pageSize) + 1);
  const first = total === 0 ? 0 : offset + 1;
  const last = Math.min(offset + pageSize, total);
  const goToPage = (target: number) => {
    const clamped = Math.min(pageCount, Math.max(1, target));
    onOffset((clamped - 1) * pageSize);
  };
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2"
      data-testid="audit-pagination"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-xs tabular-nums">
          Showing {first}–{last} of {total}
        </span>
        <Select
          items={PAGE_SIZE_OPTIONS}
          value={String(pageSize)}
          onValueChange={(next) => {
            const found = AUDIT_PAGE_SIZE_OPTIONS.find((size) => String(size) === next);
            if (found !== undefined) {
              onPageSize(found);
            }
          }}
        >
          <SelectTrigger size="sm" aria-label="Rows per page" data-testid="audit-page-size">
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
          aria-label={`Back ${AUDIT_PAGE_SECTION_JUMP} pages`}
          disabled={page === 1}
          onClick={() => goToPage(page - AUDIT_PAGE_SECTION_JUMP)}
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
        >
          <ChevronLeftIcon />
        </Button>
        {auditPageItems(page, pageCount).map((item) =>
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
              data-testid={`audit-page-${item.page}`}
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
        >
          <ChevronRightIcon />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={`Forward ${AUDIT_PAGE_SECTION_JUMP} pages`}
          disabled={page === pageCount}
          onClick={() => goToPage(page + AUDIT_PAGE_SECTION_JUMP)}
        >
          <ChevronsRightIcon />
        </Button>
      </div>
    </div>
  );
}
