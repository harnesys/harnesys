import type { ReactNode } from 'react';
import { fileExtLabel, formatBytes } from '@/shared/lib/file-meta';

export function FileCard({
  leading,
  name,
  stat,
  depth = 0,
  testId,
  onClick,
}: {
  leading: ReactNode;
  name: string;
  stat?: string;
  depth?: number;
  testId?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="flex min-h-7 w-full min-w-0 items-center gap-2 rounded-md py-1 pr-1.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      style={{ paddingLeft: 6 + depth * 12 }}
      title={name}
    >
      <span className="flex size-5 shrink-0 items-center justify-center">{leading}</span>
      <span className="min-w-0 flex-1 truncate font-medium text-[12px] leading-tight">{name}</span>
      {stat ? (
        <span className="max-w-[45%] shrink-0 truncate font-mono text-[10px] text-muted-foreground/60">
          {stat}
        </span>
      ) : null}
    </button>
  );
}

export function fileCardStat(name: string, mediaType: string | undefined, size?: number): string {
  return [size !== undefined ? formatBytes(size) : null, fileExtLabel(name, mediaType ?? '')]
    .filter(Boolean)
    .join(' · ');
}
