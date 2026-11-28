import { formatBytes } from '@/shared/lib/file-meta';
import { Progress, ProgressLabel, ProgressValue } from './progress';

interface DownloadProgress {
  receivedBytes: number;
  totalBytes: number | null;
}

type DownloadPhase = 'idle' | 'preparing' | 'downloading';

function downloadPhase(pending: boolean, progress: DownloadProgress | null): DownloadPhase {
  if (!pending) {
    return 'idle';
  }
  return progress ? 'downloading' : 'preparing';
}

function percentOf(progress: DownloadProgress): number | null {
  if (!progress.totalBytes) {
    return null;
  }
  return Math.min(100, Math.round((progress.receivedBytes / progress.totalBytes) * 100));
}

const PHASE_LABELS: Record<'preparing' | 'downloading', string> = {
  preparing: 'Preparing…',
  downloading: 'Downloading…',
};

function downloadPhaseLabel(phase: DownloadPhase, idleLabel: string): string {
  return phase === 'idle' ? idleLabel : PHASE_LABELS[phase];
}

function DownloadProgressBar({ label, progress }: { label: string; progress: DownloadProgress }) {
  const percent = percentOf(progress);
  const value =
    percent === null
      ? formatBytes(progress.receivedBytes)
      : `${formatBytes(progress.receivedBytes)} / ${formatBytes(progress.totalBytes ?? 0)} · ${percent}%`;
  return (
    <Progress value={percent} className="w-full" data-testid="download-progress">
      <ProgressLabel>{label}</ProgressLabel>
      <ProgressValue>{() => value}</ProgressValue>
    </Progress>
  );
}

export type { DownloadPhase, DownloadProgress };
export { DownloadProgressBar, downloadPhase, downloadPhaseLabel };
