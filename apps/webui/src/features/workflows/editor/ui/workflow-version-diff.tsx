import type { WorkflowVersion } from '@harnesys/contracts';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { diffWorkflowSpecs } from '../model/workflow-diff';

export function WorkflowVersionDiff({ versions }: { versions: readonly WorkflowVersion[] }) {
  const ordered = [...versions].sort((left, right) => left.versionNumber - right.versionNumber);
  const defaultTo = ordered.at(-1)?.id ?? '';
  const defaultFrom = ordered.at(-2)?.id ?? defaultTo;
  const [fromId, setFromId] = useState(defaultFrom);
  const [toId, setToId] = useState(defaultTo);
  if (ordered.length < 2) {
    return (
      <p className="text-muted-foreground text-xs" data-testid="workflow-version-diff-empty">
        Publish at least two versions to compare them.
      </p>
    );
  }
  const fromVersion = ordered.find((version) => version.id === fromId) ?? ordered[0];
  const toVersion = ordered.find((version) => version.id === toId) ?? ordered.at(-1);
  const items = ordered.map((version) => ({
    value: version.id,
    label: `v${version.versionNumber} · ${version.status}`,
  }));
  const diff =
    fromVersion && toVersion ? diffWorkflowSpecs(fromVersion.spec, toVersion.spec) : null;
  return (
    <div className="flex flex-col gap-2" data-testid="workflow-version-diff">
      <div className="flex items-center gap-2">
        <Select
          items={items}
          value={fromVersion?.id ?? null}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              setFromId(next);
            }
          }}
        >
          <SelectTrigger className="w-40" aria-label="Compare from version">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <span className="text-muted-foreground text-xs">→</span>
        <Select
          items={items}
          value={toVersion?.id ?? null}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              setToId(next);
            }
          }}
        >
          <SelectTrigger className="w-40" aria-label="Compare to version">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {diff === null || !diff.hasChanges ? (
        <p className="text-muted-foreground text-xs">No differences between these versions.</p>
      ) : (
        <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-2.5 text-xs">
          <ul className="flex flex-col gap-0.5">
            {diff.summary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <DiffList label="Nodes added" items={diff.nodesAdded} tone="ok" />
          <DiffList label="Nodes removed" items={diff.nodesRemoved} tone="danger" />
          <DiffList label="Nodes changed" items={diff.nodesChanged} tone="warn" />
          <DiffList label="Edges added" items={diff.edgesAdded} tone="ok" />
          <DiffList label="Edges removed" items={diff.edgesRemoved} tone="danger" />
          <DiffList label="Edges changed" items={diff.edgesChanged} tone="warn" />
        </div>
      )}
    </div>
  );
}

function DiffList({
  label,
  items,
  tone,
}: {
  label: string;
  items: readonly string[];
  tone: 'ok' | 'danger' | 'warn';
}) {
  if (items.length === 0) {
    return null;
  }
  const className = diffToneClass(tone);
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-1">
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}:</span>
      {items.map((item) => (
        <span key={item} className={cn('font-mono text-[10px]', className)}>
          {item}
        </span>
      ))}
    </div>
  );
}

function diffToneClass(tone: 'ok' | 'danger' | 'warn'): string {
  if (tone === 'ok') {
    return 'text-status-ok';
  }
  if (tone === 'danger') {
    return 'text-destructive';
  }
  return 'text-status-warn';
}
