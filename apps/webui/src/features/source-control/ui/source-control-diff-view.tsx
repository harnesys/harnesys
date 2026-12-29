import { useQuery } from '@tanstack/react-query';
import { Loader2Icon } from 'lucide-react';
import { type GitCheckoutScope, getGitDiff, gitDiffQueryKey } from '@/shared/api/git';
import { detectLanguage, monacoLanguageId } from '@/shared/lib/editor-languages';
import { useTheme } from '@/shared/ui/theme-provider';
import { MonacoDiffEditor } from './monaco-diff-editor';

export function SourceControlDiffView({
  projectId,
  path,
  checkout,
  sideBySide = true,
  showHeader = true,
  restage = false,
}: {
  projectId: string;
  path: string | null;
  checkout?: GitCheckoutScope;
  sideBySide?: boolean;
  showHeader?: boolean;
  restage?: boolean;
}) {
  const { theme } = useTheme();
  const diffQuery = useQuery({
    queryKey: path ? gitDiffQueryKey(projectId, path, checkout?.worktreeId) : ['git-diff-none'],
    queryFn: () => getGitDiff(projectId, path as string, checkout),
    enabled: Boolean(projectId && path),
    staleTime: 10000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (!path) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-muted-foreground text-sm">
        Select a file to view diff
      </div>
    );
  }
  if (diffQuery.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (diffQuery.isError) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-destructive text-sm">
        Failed to load diff
      </div>
    );
  }
  const data = diffQuery.data;
  if (!data) {
    return null;
  }
  if (data.isBinary) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-muted-foreground text-sm">Binary file not shown</p>
        <p className="font-mono text-muted-foreground text-xs">{data.path}</p>
      </div>
    );
  }
  const original = data.original ?? '';
  const modified = data.status === 'deleted' ? '' : (data.current ?? '');
  if (!original && !modified) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-muted-foreground text-sm">
        Empty file
      </div>
    );
  }
  return (
    <div className="source-control-diff flex min-h-0 flex-1 flex-col">
      {showHeader ? (
        <div className="flex h-7 shrink-0 items-center gap-2 border-b bg-muted/30 px-3">
          <span className="truncate font-mono text-xs">{data.path}</span>
          <span className="ml-auto rounded bg-muted px-1.5 font-mono text-[9px] text-muted-foreground uppercase">
            {data.status}
          </span>
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1">
        <MonacoDiffEditor
          theme={theme}
          language={monacoLanguageId(detectLanguage(data.path) ?? 'plaintext')}
          original={original}
          modified={modified}
          path={data.path}
          sideBySide={sideBySide}
          projectId={projectId}
          checkout={checkout}
          restage={restage}
        />
      </div>
    </div>
  );
}
