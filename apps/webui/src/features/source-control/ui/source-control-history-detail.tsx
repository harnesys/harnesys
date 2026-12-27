import type { GitCommitDetail } from '@harnesys/studio-shared';
import {
  CopyIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  Loader2Icon,
  RotateCcwIcon,
} from 'lucide-react';
import { gitStatusColorClass, useGitStatusColors } from '@/shared/lib/git-status-colors';
import { cn } from '@/shared/lib/utils';
import { Button, buttonVariants } from '@/shared/ui/button';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { toast } from '@/shared/ui/toast';
import { refLabel, statusLabel } from '../model/source-control';
import { SourceControlPatch } from './source-control-patch';

interface SourceControlHistoryDetailProps {
  detail: GitCommitDetail;
  patch: string;
  remoteUrl: string | null;
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
  onRevert: () => void;
  onRevertPending: boolean;
  onBranchFrom: () => void;
}

export function SourceControlHistoryDetail({
  detail,
  patch,
  remoteUrl,
  selectedFile,
  onSelectFile,
  onRevert,
  onRevertPending,
  onBranchFrom,
}: SourceControlHistoryDetailProps) {
  const { commit, files, body, truncated } = detail;
  const colors = useGitStatusColors((state) => state.colors);
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const deleted = files.reduce((sum, file) => sum + file.deleted, 0);
  const copySha = () => {
    void navigator.clipboard
      .writeText(commit.sha)
      .then(() => toast.add({ title: 'SHA copied' }))
      .catch(() => toast.add({ title: 'Copy failed' }));
  };
  return (
    <>
      <div className="flex shrink-0 flex-col gap-1 border-b px-3 py-2">
        <div className="flex flex-wrap items-start gap-2">
          <h3 className="min-w-0 flex-1 truncate font-medium text-sm" title={commit.subject}>
            {commit.subject}
          </h3>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-0.5">
            <Button type="button" variant="ghost" size="sm" onClick={copySha} title="Copy SHA">
              <CopyIcon />
              SHA
            </Button>
            {remoteUrl ? (
              <a
                href={remoteUrl}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'no-underline')}
                title="Open commit on remote"
              >
                <ExternalLinkIcon />
                Remote
              </a>
            ) : null}
            <Button type="button" variant="ghost" size="sm" onClick={onBranchFrom}>
              <GitBranchIcon />
              Branch
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={onRevertPending}
              onClick={onRevert}
            >
              {onRevertPending ? <Loader2Icon className="animate-spin" /> : <RotateCcwIcon />}
              Revert…
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span className="font-mono">{commit.shortSha}</span>
          <span>{commit.author.name}</span>
          <span>{new Date(commit.date).toLocaleString()}</span>
          {commit.refs.map((ref) => (
            <span key={ref} className="rounded bg-muted px-1 font-mono text-[9px]">
              {refLabel(ref)}
            </span>
          ))}
        </div>
        <div className="text-[11px] text-muted-foreground">
          {files.length} {files.length === 1 ? 'file' : 'files'} changed{' '}
          <span className="text-status-ok">+{added}</span>{' '}
          <span className="text-destructive">−{deleted}</span>
        </div>
      </div>
      {body ? (
        <div className="max-h-24 shrink-0 overflow-y-auto border-b px-3 py-2 text-xs">
          <pre className="whitespace-pre-wrap font-sans text-muted-foreground">{body}</pre>
        </div>
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
        <div className="max-h-40 w-full shrink-0 overflow-y-auto border-b md:max-h-none md:w-[260px] md:border-r md:border-b-0">
          <ul className="flex flex-col p-1">
            {files.map((file) => (
              <li key={file.path}>
                <button
                  type="button"
                  onClick={() => onSelectFile(file.path)}
                  className={cn(
                    'flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs',
                    selectedFile === file.path ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <span
                    className={cn('w-3 font-mono text-[10px]', gitStatusColorClass(file.status))}
                    style={{ color: colors[file.status] }}
                  >
                    {statusLabel(file.status)}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{file.path}</span>
                  <span className="shrink-0 font-mono text-[10px] text-status-ok">
                    +{file.added}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-destructive">
                    −{file.deleted}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <ScrollArea className="min-h-0 min-w-0 flex-1" horizontal>
          {truncated ? (
            <div className="border-b bg-muted/30 px-3 py-1 text-[10px] text-muted-foreground">
              Patch truncated
            </div>
          ) : null}
          {patch.trim() ? (
            <SourceControlPatch patch={patch} />
          ) : (
            <div className="p-4 text-muted-foreground text-xs">No textual diff</div>
          )}
        </ScrollArea>
      </div>
    </>
  );
}
