import type * as monacoNs from 'monaco-editor';
import { collectHoverDiagnostics, type HoverPeekTrigger } from '../model/hover-peek';
import { findLanguageLinkAt } from '../model/languages/registry';

type Monaco = typeof monacoNs;
type MonacoEditor = monacoNs.editor.IStandaloneCodeEditor;

const HOVER_DELAY_MS = 320;

export interface HoverPeekCallbacks {
  onDwell: (trigger: HoverPeekTrigger) => void;
  onLeave: (immediate?: boolean) => void;
}

interface PendingHover {
  key: string;
  modelUri: monacoNs.Uri;
  position: monacoNs.IPosition;
  word: string;
  anchor: { x: number; y: number };
}

export function bindMonacoHoverPeek(
  editor: MonacoEditor,
  monaco: Monaco,
  callbacks: HoverPeekCallbacks,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: PendingHover | null = null;
  let dwelling = false;
  let disposed = false;
  let disposeSub: monacoNs.IDisposable | null = null;
  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const leave = (immediate = false) => {
    clearTimer();
    const hadHover = pending !== null || dwelling;
    pending = null;
    dwelling = false;
    if (hadHover || immediate) {
      callbacks.onLeave(immediate);
    }
  };
  const fire = (hover: PendingHover) => {
    if (disposed) {
      return;
    }
    const currentModel = monaco.editor.getModel(hover.modelUri);
    if (!currentModel || currentModel.isDisposed()) {
      return;
    }
    callbacks.onDwell({
      monaco,
      model: currentModel,
      position: hover.position,
      word: hover.word,
      anchor: hover.anchor,
    });
  };
  const onMouseMove = editor.onMouseMove((event) => {
    const browserEvent = event.event.browserEvent;
    if (
      browserEvent.metaKey ||
      browserEvent.ctrlKey ||
      browserEvent.altKey ||
      browserEvent.buttons !== 0
    ) {
      leave(false);
      return;
    }
    const position = event.target.position;
    const model = editor.getModel();
    if (!position || !model) {
      leave(false);
      return;
    }
    const key = hoverKey(monaco, model, position);
    if (!key) {
      leave(false);
      return;
    }
    const anchor = { x: browserEvent.clientX, y: browserEvent.clientY };
    if (pending?.key === key) {
      pending.anchor = anchor;
      return;
    }
    leave(false);
    pending = {
      key,
      modelUri: model.uri,
      position: { lineNumber: position.lineNumber, column: position.column },
      word: model.getWordAtPosition(position)?.word ?? '',
      anchor,
    };
    timer = setTimeout(() => {
      timer = null;
      if (disposed || pending?.key !== key) {
        return;
      }
      dwelling = true;
      fire(pending);
    }, HOVER_DELAY_MS);
  });
  const onMarkers = monaco.editor.onDidChangeMarkers((uris) => {
    if (!dwelling || !pending) {
      return;
    }
    if (!uris.some((uri) => uri.toString() === pending?.modelUri.toString())) {
      return;
    }
    fire(pending);
  });
  const onMouseLeave = editor.onMouseLeave(() => {
    leave(false);
  });
  const onScroll = editor.onDidScrollChange(() => {
    leave(true);
  });
  const onModelChange = editor.onDidChangeModel(() => {
    leave(true);
  });
  const onContentChange = editor.onDidChangeModelContent(() => {
    leave(true);
  });
  const onMouseDown = editor.onMouseDown(() => {
    leave(true);
  });
  const onKeyDown = editor.onKeyDown(() => {
    leave(true);
  });
  const onDomMouseDown = () => {
    leave(true);
  };
  const domNode = editor.getDomNode();
  domNode?.addEventListener('mousedown', onDomMouseDown, true);
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    clearTimer();
    pending = null;
    dwelling = false;
    onMouseMove.dispose();
    onMarkers.dispose();
    onMouseLeave.dispose();
    onScroll.dispose();
    onModelChange.dispose();
    onContentChange.dispose();
    onMouseDown.dispose();
    onKeyDown.dispose();
    domNode?.removeEventListener('mousedown', onDomMouseDown, true);
    disposeSub?.dispose();
  };
  disposeSub = editor.onDidDispose(dispose);
  return dispose;
}

function hoverKey(
  monaco: Monaco,
  model: monacoNs.editor.ITextModel,
  position: monacoNs.IPosition,
): string | null {
  const linkHit = findLanguageLinkAt(model, position);
  if (linkHit) {
    return `m:${model.uri.toString()}:${position.lineNumber}:${linkHit.match.startColumn}-${linkHit.match.endColumn}`;
  }
  const word = model.getWordAtPosition(position);
  if (word) {
    return `w:${model.uri.toString()}:${position.lineNumber}:${word.startColumn}-${word.endColumn}`;
  }
  if (collectHoverDiagnostics(monaco, model, position).length === 0) {
    return null;
  }
  return `d:${model.uri.toString()}:${position.lineNumber}:${position.column}`;
}
