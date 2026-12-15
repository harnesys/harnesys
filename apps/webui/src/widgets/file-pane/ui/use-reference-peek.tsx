import type { editor } from 'monaco-editor';
import { type RefObject, useEffect, useState } from 'react';
import { useOpenFile } from '@/features/ide';
import type { ProjectFileRef } from '@/features/open-file';
import { setPendingReveal } from '../model/definition-reveal';
import type {
  ReferencePeekItem,
  ReferencePeekRequest,
  ReferencePeekTrigger,
} from '../model/reference-peek';
import { ReferencesPeek } from './references-peek';

interface UseReferencePeekArgs {
  project: ProjectFileRef | null;
  path: string;
  currentContent: string;
  theme: string;
  editorRef: RefObject<editor.IStandaloneCodeEditor | null>;
  hidden?: boolean;
}

export function useReferencePeek({
  project,
  path,
  currentContent,
  theme,
  editorRef,
  hidden = false,
}: UseReferencePeekArgs) {
  const openProjectFile = useOpenFile();
  const [request, setRequest] = useState<ReferencePeekRequest | null>(null);
  useEffect(() => {
    if (hidden) {
      setRequest(null);
    }
  }, [hidden]);
  const handleTrigger = (trigger: ReferencePeekTrigger) => {
    if (!project) {
      return;
    }
    setRequest({
      ...trigger,
      projectId: project.projectId,
      ...(project.worktreeId ? { worktreeId: project.worktreeId } : {}),
      sourcePath: path,
    });
  };
  const close = () => {
    setRequest(null);
  };
  const openReference = (item: ReferencePeekItem) => {
    setRequest(null);
    if (!project) {
      return;
    }
    const targetPath = item.path.replace(/^\/+/, '');
    const currentPath = path.replace(/^\/+/, '');
    if (targetPath === currentPath) {
      const editorInstance = editorRef.current;
      if (editorInstance) {
        const position = {
          lineNumber: item.range.startLineNumber,
          column: item.range.startColumn,
        };
        editorInstance.setPosition(position);
        editorInstance.revealPositionInCenter(position);
        editorInstance.focus();
      }
      return;
    }
    setPendingReveal({
      path: targetPath,
      lineNumber: item.range.startLineNumber,
      column: item.range.startColumn,
    });
    openProjectFile({
      source: 'project',
      projectId: project.projectId,
      path: targetPath,
      ...(project.worktreeId ? { worktreeId: project.worktreeId } : {}),
      ...(project.worktreeBranch ? { worktreeBranch: project.worktreeBranch } : {}),
    });
  };
  const popup = (
    <ReferencesPeek
      request={hidden ? null : request}
      currentPath={path}
      currentContent={currentContent}
      theme={theme}
      onClose={close}
      onOpen={openReference}
    />
  );
  return {
    onReferenceTrigger: handleTrigger,
    popup,
    isOpen: request !== null && !hidden,
  };
}
