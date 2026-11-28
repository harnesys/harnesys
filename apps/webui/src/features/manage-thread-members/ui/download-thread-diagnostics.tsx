import { useMutation } from '@tanstack/react-query';
import { DownloadIcon, Loader2Icon } from 'lucide-react';
import { useState } from 'react';
import type { Thread } from '@/entities/thread';
import { downloadThreadExport } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import {
  type DownloadProgress,
  DownloadProgressBar,
  downloadPhase,
  downloadPhaseLabel,
} from '@/shared/ui/download-progress';
import { toast } from '@/shared/ui/toast';

export function DownloadThreadDiagnostics({ thread }: { thread: Thread }) {
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const downloadMutation = useMutation({
    mutationFn: () =>
      downloadThreadExport(thread.id, (receivedBytes, totalBytes) =>
        setProgress({ receivedBytes, totalBytes }),
      ),
    onError: (error: unknown) => {
      toast.add({
        title: 'Could not download thread',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    },
    onSettled: () => setProgress(null),
  });
  const pending = downloadMutation.isPending;
  const label = downloadPhaseLabel(downloadPhase(pending, progress), 'Download diagnostics');
  return (
    <div className="flex w-full flex-col gap-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        disabled={pending}
        aria-busy={pending}
        aria-label="Download thread diagnostics"
        title="Download thread diagnostics"
        data-testid="thread-download-diagnostics"
        onClick={() => downloadMutation.mutate()}
      >
        {pending ? (
          <Loader2Icon className="size-3 animate-spin" />
        ) : (
          <DownloadIcon className="size-3" />
        )}
        {label}
      </Button>
      {progress ? (
        <DownloadProgressBar label="Downloading diagnostics" progress={progress} />
      ) : null}
    </div>
  );
}
