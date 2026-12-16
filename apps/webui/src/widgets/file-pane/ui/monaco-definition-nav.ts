import type * as monacoNs from 'monaco-editor';
import { openFile } from '@/features/ide';
import { projectPathFromMonacoResource } from '@/shared/lib/monaco-project-path';
import { setPendingReveal } from '../model/definition-reveal';
import { getMonacoProjectContext } from './monaco-project-context';

type Monaco = typeof monacoNs;

export function bindMonacoDefinitionOpener(monaco: Monaco): () => void {
  const disposable = monaco.editor.registerEditorOpener({
    openCodeEditor(_source, resource, selectionOrPosition) {
      const context = getMonacoProjectContext();
      if (!context) {
        return false;
      }
      const target = projectPathFromMonacoResource(resource);
      if (!target || target === context.filePath.replace(/^\/+/, '')) {
        return false;
      }
      if (selectionOrPosition) {
        const reveal =
          'startLineNumber' in selectionOrPosition
            ? {
                lineNumber: selectionOrPosition.startLineNumber,
                column: selectionOrPosition.startColumn,
              }
            : {
                lineNumber: selectionOrPosition.lineNumber,
                column: selectionOrPosition.column,
              };
        setPendingReveal({ path: target, ...reveal });
      }
      openFile({ source: 'project', projectId: context.projectId, path: target });
      return true;
    },
  });
  return () => disposable.dispose();
}
