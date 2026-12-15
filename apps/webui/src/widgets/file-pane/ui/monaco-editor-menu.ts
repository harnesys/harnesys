import type * as monacoNs from 'monaco-editor';

type Monaco = typeof monacoNs;
type MonacoEditor = monacoNs.editor.IStandaloneCodeEditor;

export interface EditorMenuAnchor {
  x: number;
  y: number;
}

export interface EditorContextMenuTrigger {
  monaco: Monaco;
  editor: MonacoEditor;
  anchor: EditorMenuAnchor;
}

export interface EditorCommandPaletteTrigger {
  monaco: Monaco;
  editor: MonacoEditor;
}

export interface EditorMenuCallbacks {
  onContextMenu: (trigger: EditorContextMenuTrigger) => void;
  onCommandPalette: (trigger: EditorCommandPaletteTrigger) => void;
}

export function bindMonacoEditorMenus(
  editor: MonacoEditor,
  monaco: Monaco,
  callbacks: EditorMenuCallbacks,
): () => void {
  const domNode = editor.getDomNode();
  let disposed = false;
  let disposeSub: monacoNs.IDisposable | null = null;
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const target = editor.getTargetAtClientPoint(event.clientX, event.clientY);
    const position = target?.position;
    if (position) {
      const selections = editor.getSelections() ?? [];
      if (!selections.some((selection) => selection.containsPosition(position))) {
        editor.setPosition(position);
      }
    }
    editor.focus();
    callbacks.onContextMenu({
      monaco,
      editor,
      anchor: { x: Math.round(event.clientX), y: Math.round(event.clientY) },
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const paletteKey =
      event.key === 'F1' || ((event.metaKey || event.ctrlKey) && event.shiftKey && key === 'p');
    if (!paletteKey) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    callbacks.onCommandPalette({ monaco, editor });
  };
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    domNode?.removeEventListener('contextmenu', onContextMenu, true);
    domNode?.removeEventListener('keydown', onKeyDown, true);
    disposeSub?.dispose();
  };
  domNode?.addEventListener('contextmenu', onContextMenu, true);
  domNode?.addEventListener('keydown', onKeyDown, true);
  disposeSub = editor.onDidDispose(dispose);
  return dispose;
}
