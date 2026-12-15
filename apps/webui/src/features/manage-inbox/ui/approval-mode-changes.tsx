import type { AgentChangeModeChange, AgentChangeModeKind } from '@harnesys/studio-shared';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { useState } from 'react';

export function ModeChanges({ changes }: { changes: AgentChangeModeChange[] }) {
  if (changes.length === 0) {
    return <p className="text-[12px] text-muted-foreground">No mode changes</p>;
  }
  return (
    <div className="flex flex-col divide-y divide-border/20">
      {changes.map((change) => (
        <ModeChangeRow key={`${change.kind}-${change.id}`} change={change} />
      ))}
    </div>
  );
}

function ModeChangeRow({ change }: { change: AgentChangeModeChange }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-2 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span aria-hidden className="w-2 shrink-0 font-mono text-[11.5px] text-muted-foreground">
          {markerOf(change.kind)}
        </span>
        <span className="min-w-0 break-words font-medium text-[12.5px] text-foreground">
          {change.name}
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">{change.id}</span>
        <span className="text-[10px] text-muted-foreground uppercase tracking-wide">
          {labelOf(change.kind)}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-1 pl-4">
        {change.description ? (
          <p className="whitespace-pre-wrap break-words text-[12px] text-muted-foreground leading-relaxed">
            {change.description}
          </p>
        ) : null}
        {change.kind === 'changed' && change.changes.length > 0 ? (
          <dl className="flex flex-col gap-0.5">
            {change.changes.map((field) => (
              <div key={field.label} className="flex min-w-0 gap-2">
                <dt className="w-20 shrink-0 text-[10.5px] text-muted-foreground uppercase tracking-wide">
                  {field.label}
                </dt>
                <dd className="min-w-0 break-words font-mono text-[11px] text-foreground/85 leading-relaxed">
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {change.instructions ? <InstructionsDisclosure instructions={change.instructions} /> : null}
      </div>
    </div>
  );
}

function markerOf(kind: AgentChangeModeKind): string {
  if (kind === 'added') {
    return '+';
  }
  if (kind === 'removed') {
    return '−';
  }
  return '~';
}

function labelOf(kind: AgentChangeModeKind): string {
  if (kind === 'added') {
    return 'New mode';
  }
  if (kind === 'removed') {
    return 'Removed';
  }
  return 'Changed';
}

function InstructionsDisclosure({ instructions }: { instructions: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded text-[11px] text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        {open ? 'Hide instructions' : 'Instructions'}
        {open ? (
          <ChevronUpIcon className="size-3 shrink-0" aria-hidden />
        ) : (
          <ChevronDownIcon className="size-3 shrink-0" aria-hidden />
        )}
      </button>
      {open ? (
        <pre className="max-h-40 w-full overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/30 px-2.5 py-2 font-sans text-[11.5px] text-foreground/80 leading-relaxed">
          {instructions}
        </pre>
      ) : null}
    </div>
  );
}
