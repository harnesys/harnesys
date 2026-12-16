import type * as monacoNs from 'monaco-editor';
import { openFile } from '@/features/ide';
import { findLanguageLinkAt } from '../model/languages/registry';
import { getMonacoProjectContext } from './monaco-project-context';

type MonacoEditor = monacoNs.editor.IStandaloneCodeEditor;

export function bindMonacoLanguageLinks(editor: MonacoEditor): () => void {
  const mouseDisposable = editor.onMouseDown((event) => {
    if (!(event.event.metaKey || event.event.ctrlKey) || event.event.rightButton) {
      return;
    }
    const position = event.target.position;
    const model = editor.getModel();
    if (!position || !model) {
      return;
    }
    const hit = findLanguageLinkAt(model, position);
    if (!hit) {
      return;
    }
    const context = getMonacoProjectContext();
    if (!context) {
      return;
    }
    event.event.preventDefault();
    event.event.stopPropagation();
    void hit.support
      .resolveTarget(context, hit.match)
      .then((target) => {
        if (!target) {
          return;
        }
        openFile({ source: 'project', projectId: context.projectId, path: target });
      })
      .catch(() => undefined);
  });
  return () => mouseDisposable.dispose();
}
