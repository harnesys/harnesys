import { CheckIcon, CopyIcon } from 'lucide-react';
import { useState } from 'react';
import { formatJsonText } from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';

export interface RunJsonBlockProps {
  value: unknown;
  testId?: string;
  className?: string;
  emptyLabel?: string;
  maxHeightClass?: string;
}

export function RunJsonBlock({
  value,
  testId,
  className,
  emptyLabel = 'No data',
  maxHeightClass = 'max-h-64',
}: RunJsonBlockProps) {
  const [copied, setCopied] = useState(false);
  if (value === undefined) {
    return (
      <p
        className={cn('text-muted-foreground text-xs', className)}
        data-testid={testId === undefined ? undefined : `${testId}-empty`}
      >
        {emptyLabel}
      </p>
    );
  }
  const text = formatJsonText(value);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.add({
        type: 'error',
        title: 'Could not copy',
        description: 'Clipboard access is unavailable.',
      });
    }
  };
  return (
    <div
      className={cn('relative min-w-0 rounded-md border bg-muted/30', className)}
      data-testid={testId}
    >
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="absolute top-1 right-1 z-10 bg-background/80"
        aria-label="Copy JSON"
        title="Copy JSON"
        data-testid={testId === undefined ? undefined : `${testId}-copy`}
        onClick={() => void copy()}
      >
        {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
      </Button>
      <pre
        className={cn(
          'overflow-auto whitespace-pre-wrap break-words p-2 pr-8 font-mono text-[11px] leading-4',
          maxHeightClass,
        )}
      >
        {text.length === 0 ? emptyLabel : text}
      </pre>
    </div>
  );
}
