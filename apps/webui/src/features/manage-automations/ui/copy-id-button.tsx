import { CheckIcon, CopyIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/ui/toast';

export function CopyIdButton({
  label,
  value,
  display,
  className,
}: {
  label: string;
  value: string;
  display?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1500);
      toast.add({ title: `${label} copied` });
    } catch {
      toast.add({ title: `Could not copy ${label.toLowerCase()}`, type: 'error' });
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={`Copy ${label.toLowerCase()}: ${value}`}
      aria-label={`Copy ${label.toLowerCase()}`}
      className={cn(
        'group -mx-1.5 inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-muted-foreground text-xs transition-colors hover:bg-muted/60 hover:text-foreground',
        className,
      )}
    >
      <span className="shrink-0">{label}</span>
      {display ? (
        <span className="min-w-0 truncate font-mono text-[11px] text-foreground/80">{display}</span>
      ) : null}
      {copied ? (
        <CheckIcon className="size-3 shrink-0 text-status-ok" aria-hidden />
      ) : (
        <CopyIcon className="size-3 shrink-0 opacity-60 group-hover:opacity-100" aria-hidden />
      )}
    </button>
  );
}
