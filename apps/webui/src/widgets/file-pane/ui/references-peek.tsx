import { XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/shared/ui/button';
import { Resizer } from '@/shared/ui/resizer';
import { Spinner } from '@/shared/ui/spinner';
import { createQueryCancellation } from '../model/query-cancellation';
import {
  queryReferences,
  type ReferencePeekItem,
  type ReferencePeekRequest,
} from '../model/reference-peek';
import { useFloatingWindow } from '../model/use-floating-window';
import { useReferenceSplit } from '../model/use-reference-split';
import { ReferencePreviewEditor } from './reference-preview-editor';
import { ReferenceUsageList } from './reference-usage-list';

interface ReferencesPeekProps {
  request: ReferencePeekRequest | null;
  currentPath: string;
  currentContent: string;
  theme: string;
  onClose: () => void;
  onOpen: (item: ReferencePeekItem) => void;
}

interface PeekState {
  loading: boolean;
  failed: boolean;
  items: ReferencePeekItem[];
}

const EMPTY_STATE: PeekState = { loading: false, failed: false, items: [] };

export function ReferencesPeek({
  request,
  currentPath,
  currentContent,
  theme,
  onClose,
  onOpen,
}: ReferencesPeekProps) {
  const [state, setState] = useState<PeekState>(EMPTY_STATE);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const popupRef = useRef<HTMLDivElement>(null);
  const split = useReferenceSplit();
  const floating = useFloatingWindow(request, request?.anchor ?? { x: 0, y: 0 });
  useEffect(() => {
    if (!request) {
      setState(EMPTY_STATE);
      setSelectedIndex(0);
      return;
    }
    let active = true;
    const cancellation = createQueryCancellation();
    setState({ loading: true, failed: false, items: [] });
    setSelectedIndex(0);
    void queryReferences({
      monaco: request.monaco,
      model: request.model,
      position: request.position,
      sourceId: request.projectId,
      worktreeId: request.worktreeId,
      token: cancellation.token,
    })
      .then((items) => {
        if (!active) {
          return;
        }
        setState({ loading: false, failed: false, items });
        setSelectedIndex(0);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setState({ loading: false, failed: true, items: [] });
      });
    return () => {
      active = false;
      cancellation.cancel();
    };
  }, [request]);
  const selected =
    state.items.length > 0
      ? state.items[Math.min(selectedIndex, state.items.length - 1)]
      : undefined;
  useEffect(() => {
    if (!request) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (state.items.length === 0) {
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((index) => Math.min(index + 1, state.items.length - 1));
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((index) => Math.max(index - 1, 0));
        return;
      }
      if (event.key === 'Enter' && selected) {
        event.preventDefault();
        event.stopPropagation();
        onOpen(selected);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [request, state.items, selected, onClose, onOpen]);
  useEffect(() => {
    if (!request) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !popupRef.current?.contains(event.target)) {
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [request, onClose]);
  if (!request) {
    return null;
  }
  const selectedModel = selected ? request.monaco.editor.getModel(selected.uri) : null;
  const isCurrentFile =
    selected !== undefined && normalizePath(selected.path) === normalizePath(currentPath);
  let previewContent: string | null = null;
  if (selected) {
    if (isCurrentFile) {
      previewContent = currentContent;
    } else if (selectedModel && !selectedModel.isDisposed()) {
      previewContent = selectedModel.getValue();
    }
  }
  const popup = (
    <div
      ref={popupRef}
      role="dialog"
      aria-label={`Usages of ${request.word}`}
      data-testid="references-peek"
      data-modal="true"
      className="fixed z-[100] flex flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl ring-1 ring-black/5"
      style={{
        left: floating.rect.left,
        top: floating.rect.top,
        width: floating.rect.width,
        height: floating.rect.height,
      }}
      onMouseDown={(event) => {
        if (!(event.target instanceof Element) || !event.target.closest('[data-drag-handle]')) {
          return;
        }
        if (event.target.closest('button')) {
          return;
        }
        floating.onDragStart(event);
      }}
    >
      <header
        data-drag-handle
        className="flex h-9 shrink-0 cursor-move select-none items-center gap-2 border-border/70 border-b bg-muted/30 px-3 active:cursor-grabbing"
      >
        <span className="shrink-0 font-semibold text-sm">{request.word}</span>
        <span className="min-w-0 truncate text-muted-foreground text-xs">
          ({request.sourcePath})
        </span>
        <span className="ml-auto shrink-0 text-muted-foreground text-xs tabular-nums">
          {usageSummary(state)}
        </span>
        <Button variant="ghost" size="icon-xs" aria-label="Close usages" onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <div ref={split.containerRef} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto p-1" role="listbox" aria-label="Usages">
          <ReferenceUsageList
            loading={state.loading}
            failed={state.failed}
            items={state.items}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
            onOpen={onOpen}
          />
        </div>
        <Resizer
          label="Resize usage preview"
          testId="references-peek-resize"
          orientation="vertical"
          dragging={split.dragging}
          onResizeStart={split.onResizeStart}
        />
        <div className="min-h-0 shrink-0" style={{ height: split.previewHeight }}>
          {renderPreview({
            selected,
            previewContent,
            theme,
            loading: state.loading,
            failed: state.failed,
            hasItems: state.items.length > 0,
          })}
        </div>
      </div>
      <footer className="flex h-6 shrink-0 items-center gap-2 border-border/70 border-t bg-muted/20 px-3 pr-6 font-mono text-[10px] text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{selected?.path ?? request.sourcePath}</span>
        <span className="shrink-0">Enter to open · Esc to close</span>
      </footer>
      <button
        type="button"
        aria-label="Resize usages window"
        title="Resize"
        data-testid="references-peek-window-resize"
        onMouseDown={floating.onResizeStart}
        className="absolute right-0 bottom-0 z-10 flex size-5 cursor-nwse-resize items-end justify-end p-1 text-muted-foreground/60 outline-none hover:text-muted-foreground"
      >
        <span className="size-2 border-current border-r-2 border-b-2" aria-hidden="true" />
      </button>
    </div>
  );
  return createPortal(popup, document.body);
}

function usageSummary(state: PeekState): string {
  if (state.loading) {
    return 'Searching…';
  }
  if (state.failed) {
    return 'Search failed';
  }
  return `${state.items.length} ${state.items.length === 1 ? 'usage' : 'usages'}`;
}

interface ReferencePreviewState {
  selected: ReferencePeekItem | undefined;
  previewContent: string | null;
  theme: string;
  loading: boolean;
  failed: boolean;
  hasItems: boolean;
}

function renderPreview(state: ReferencePreviewState) {
  if (state.loading) {
    return <PreviewHint text="Loading usages…" loading />;
  }
  if (state.failed) {
    return <PreviewHint text="Usages are unavailable for this symbol." />;
  }
  if (!state.hasItems || !state.selected) {
    return <PreviewHint text="No usages to preview." />;
  }
  if (state.previewContent === null) {
    return <PreviewHint text="Preview is unavailable for this file." />;
  }
  return (
    <ReferencePreviewEditor
      key={state.selected.path}
      path={state.selected.path}
      content={state.previewContent}
      theme={state.theme}
      range={state.selected.range}
    />
  );
}

function PreviewHint({ text, loading = false }: { text: string; loading?: boolean }) {
  return (
    <div className="flex h-full items-center justify-center gap-2 bg-background/40 p-4 text-center text-muted-foreground text-xs">
      {loading ? <Spinner className="size-3.5" /> : null}
      <span>{text}</span>
    </div>
  );
}

function normalizePath(path: string): string {
  return path.replace(/^\/+/, '');
}
