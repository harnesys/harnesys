import type { NodeViewProps } from '@tiptap/core';
import { NodeViewWrapper } from '@tiptap/react';
import { XIcon } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useState,
} from 'react';
import { type EntityKind, isEntityKind, isValidEntityRef } from '@/shared/lib/entity-kinds';
import { formatBytes } from '@/shared/lib/file-meta';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { EntityChipIcon } from '@/shared/ui/entity-chip';
import { Textarea } from '@/shared/ui/textarea';
import {
  getPendingFile,
  isPendingFileEditableText,
  updatePendingFileText,
} from '../model/pending-files';

export function EntityChipView(props: NodeViewProps) {
  const kind = props.node.attrs.kind;
  const { ref } = props.node.attrs;
  const href = props.node.attrs.href as string;
  const token = props.node.attrs.token as string;
  const context = (props.node.attrs.context as string | undefined) ?? '';
  if (!isEntityKind(kind) || !isValidEntityRef(kind, ref)) {
    return null;
  }
  if (kind === 'file' && token) {
    return <UploadFileChip props={props} token={token} name={ref} />;
  }
  const title = entityChipTitle(kind, ref, href, context);
  const label = entityChipLabel(kind, ref);
  return (
    <NodeViewWrapper
      as="span"
      className="inline-flex h-6 max-w-60 items-center gap-1.5 rounded-md bg-muted/70 px-1.5 align-middle font-medium text-[11px] leading-none"
      title={title}
    >
      <EntityChipIcon kind={kind} ref={ref} />
      <span className="truncate">{label}</span>
    </NodeViewWrapper>
  );
}

function UploadFileChip({
  props,
  token,
  name,
}: {
  props: NodeViewProps;
  token: string;
  name: string;
}) {
  const [file, setFile] = useState<File | undefined>(() => getPendingFile(token));
  const editable = isPendingFileEditableText(token);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [loadingText, setLoadingText] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    const pending = getPendingFile(token);
    if (!pending?.type.startsWith('image/')) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(pending);
    setPreview(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [token]);
  const title = file && file.size > 0 ? `${name} · ${formatBytes(file.size)}` : name;
  function openEditor() {
    if (!editable) {
      return;
    }
    const pending = getPendingFile(token);
    if (!pending) {
      return;
    }
    setDraft('');
    setLoadingText(true);
    setEditorOpen(true);
    void pending
      .text()
      .then((text) => setDraft(text))
      .catch(() => setDraft(''))
      .finally(() => setLoadingText(false));
  }
  function saveEditor() {
    const next = updatePendingFileText(token, draft);
    if (next) {
      setFile(next);
    }
    setEditorOpen(false);
  }
  function remove() {
    const pos = props.getPos();
    if (pos === undefined) {
      return;
    }
    props.editor
      .chain()
      .focus()
      .deleteRange({ from: pos, to: pos + props.node.nodeSize })
      .run();
  }
  return (
    <>
      <NodeViewWrapper
        as="span"
        className={`group inline-flex h-6 max-w-60 items-center gap-1.5 rounded-md bg-muted/70 px-1.5 align-middle font-medium text-[11px] leading-none ${editable ? 'cursor-pointer transition-colors hover:bg-muted' : ''}`}
        title={editable ? `${title} — click to edit` : title}
        role={editable ? 'button' : undefined}
        tabIndex={editable ? 0 : undefined}
        onMouseDown={(event: ReactMouseEvent<HTMLSpanElement>) => {
          if (editable) {
            event.preventDefault();
          }
        }}
        onClick={openEditor}
        onKeyDown={(event: ReactKeyboardEvent<HTMLSpanElement>) => {
          if (editable && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            openEditor();
          }
        }}
      >
        {preview ? (
          <img src={preview} alt="" className="size-4 shrink-0 rounded-sm object-cover" />
        ) : (
          <EntityChipIcon kind="file" ref={name} />
        )}
        <span className="truncate">{name}</span>
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            remove();
          }}
          className="shrink-0 rounded-sm text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
        >
          <XIcon className="size-3" />
        </button>
      </NodeViewWrapper>
      {editable ? (
        <Dialog
          open={editorOpen}
          onOpenChange={(open) => {
            if (!open) {
              setEditorOpen(false);
            }
          }}
        >
          <DialogContent
            layoutKey="pasted-text-editor"
            className="flex max-h-[85vh] flex-col p-4 sm:max-w-2xl"
            data-testid="pasted-text-dialog"
          >
            <DialogHeader>
              <DialogTitle className="font-semibold text-sm">Edit pasted text</DialogTitle>
              <DialogDescription className="text-xs">{name}</DialogDescription>
            </DialogHeader>
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              readOnly={loadingText}
              className="max-h-[55vh] min-h-[40vh] flex-1 resize-none overflow-y-auto font-mono text-xs [field-sizing:fixed]"
              data-testid="pasted-text-editor"
            />
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={saveEditor} disabled={loadingText}>
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

function entityChipTitle(kind: EntityKind, ref: string, href: string, context: string): string {
  if (kind === 'preview-element') {
    return context.length > 0 ? context : ref;
  }
  if (kind === 'mention') {
    return `@${ref}`;
  }
  if (href && kind !== 'skill') {
    return `${ref} → ${href}`;
  }
  return ref;
}

function entityChipLabel(kind: EntityKind, ref: string): string {
  return kind === 'mention' ? `@${ref}` : ref;
}
