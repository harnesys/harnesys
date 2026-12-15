import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CodeIcon,
  DownloadIcon,
  PencilIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import {
  FileViewerToolbar,
  ViewerToolbarButton,
  type ViewerWidthMode,
  ViewerWidthToggle,
} from '@/shared/ui/file-viewer-toolbar';
import { Input } from '@/shared/ui/input';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';
import { type CsvSort, parseCsv, sortCsvRows } from '../model/csv-parse';
import { CsvTable } from './csv-table';

const PAGE_SIZE = 100;

export function CsvFilePreview({
  text,
  path,
  displayPath,
  readOnly,
  dirty,
  onToggleMode,
}: {
  text: string;
  path: string;
  displayPath: string;
  readOnly: boolean;
  dirty: boolean;
  onToggleMode: () => void;
}) {
  const [widthMode, setWidthMode] = useState<ViewerWidthMode>('container');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<CsvSort | null>(null);
  const [page, setPage] = useState(0);
  const table = parseCsv(text);
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? table.rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(needle)))
    : table.rows;
  const sorted = sort ? sortCsvRows(filtered, sort, table.columnKinds) : filtered;
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const toggleSort = (column: number) => {
    setSort((current) => {
      if (!current || current.column !== column) {
        return { column, direction: 'asc' };
      }
      if (current.direction === 'asc') {
        return { column, direction: 'desc' };
      }
      return null;
    });
    setPage(0);
  };
  const downloadFile = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = path.slice(path.lastIndexOf('/') + 1);
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col bg-muted/20"
      data-testid="csv-file-preview"
    >
      <FileViewerToolbar>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-1.5 size-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-6 w-36 pl-6 text-xs"
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            placeholder="Search rows..."
            value={query}
          />
          {query ? (
            <button
              aria-label="Clear search"
              className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setQuery('')}
              type="button"
            >
              <XIcon className="size-3" />
            </button>
          ) : null}
        </div>
        <ViewerWidthToggle
          mode={widthMode}
          onToggle={() => setWidthMode(widthMode === 'full' ? 'container' : 'full')}
        />
        <ViewerToolbarButton
          icon={readOnly ? CodeIcon : PencilIcon}
          label={readOnly ? 'Show source' : 'Edit source'}
          testId="csv-mode-toggle"
          onClick={onToggleMode}
        />
        <ViewerToolbarButton
          icon={DownloadIcon}
          label="Download"
          testId="csv-download"
          onClick={downloadFile}
        />
      </FileViewerToolbar>
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background p-4 shadow-sm',
            widthMode === 'container' && 'mx-auto w-full max-w-6xl',
          )}
        >
          {table.rows.length === 0 ? <PreviewHint text="This file has no data rows." /> : null}
          {table.rows.length > 0 ? (
            <div className="min-h-0 flex-1 overflow-auto">
              <CsvTable
                columnKinds={table.columnKinds}
                header={table.header}
                onSortToggle={toggleSort}
                rows={pageRows}
                sort={sort}
              />
            </div>
          ) : null}
        </div>
      </div>
      <FileViewerStatusBar path={displayPath} dirty={dirty}>
        <span className="px-1 tabular-nums">
          {table.rows.length.toLocaleString('en-US')} rows × {table.header.length} cols
        </span>
        {table.truncated ? (
          <span className="whitespace-nowrap rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-600 text-xs dark:text-amber-400">
            Truncated to first {table.rows.length.toLocaleString('en-US')} rows
          </span>
        ) : null}
        {table.rows.length > 0 ? (
          <>
            <span className="px-1 tabular-nums">
              Rows {(safePage * PAGE_SIZE + 1).toLocaleString('en-US')}–
              {Math.min((safePage + 1) * PAGE_SIZE, sorted.length).toLocaleString('en-US')} of{' '}
              {sorted.length.toLocaleString('en-US')}
              {needle ? ` (filtered from ${table.rows.length.toLocaleString('en-US')})` : ''}
            </span>
            <Button
              aria-label="Previous page"
              className="size-5"
              disabled={safePage === 0}
              onClick={() => setPage(safePage - 1)}
              size="icon"
              variant="ghost"
            >
              <ChevronLeftIcon className="size-3" />
            </Button>
            <span className="px-1 tabular-nums">
              Page {safePage + 1} of {pageCount}
            </span>
            <Button
              aria-label="Next page"
              className="size-5"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage(safePage + 1)}
              size="icon"
              variant="ghost"
            >
              <ChevronRightIcon className="size-3" />
            </Button>
          </>
        ) : null}
      </FileViewerStatusBar>
    </div>
  );
}
