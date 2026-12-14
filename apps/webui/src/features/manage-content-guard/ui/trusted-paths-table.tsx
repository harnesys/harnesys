import type { Source } from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';

function normalize(path: string): string {
  return path.trim().replace(/\/+$/, '');
}

export function TrustedPathsTable({
  paths,
  sources,
  onChange,
}: {
  paths: readonly string[];
  sources: readonly Source[];
  onChange: (next: string[]) => void;
}) {
  const trusted = new Set(paths);
  const sourcePaths = sources.flatMap((source) => (source.path === null ? [] : [source.path]));
  const untrusted = sourcePaths.filter((path) => !trusted.has(normalize(path)));
  const custom = paths.filter(
    (path) => !sourcePaths.some((sourcePath) => normalize(sourcePath) === normalize(path)),
  );

  const toggle = (path: string, on: boolean): void => {
    const root = normalize(path);
    onChange(
      on
        ? [...paths.filter((entry) => normalize(entry) !== root), root]
        : paths.filter((entry) => normalize(entry) !== root),
    );
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <div
        className="overflow-hidden rounded-lg border"
        data-testid="content-guard-trusted-paths-table"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
                <th className="w-14 px-3 py-2 font-medium">Trusted</th>
                <th className="w-44 px-3 py-2 font-medium">Source</th>
                <th className="px-3 py-2 font-medium">Path prefix</th>
                <th className="w-12 px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => {
                const path = source.path;
                const on = path !== null && trusted.has(normalize(path));
                return (
                  <tr
                    key={source.id}
                    className="border-b last:border-b-0"
                    data-testid={`content-guard-trusted-source-${source.id}`}
                  >
                    <td className="px-3 py-2 align-top">
                      <Switch
                        checked={on}
                        size="sm"
                        disabled={path === null}
                        aria-label={`Trust results from ${source.name}`}
                        onCheckedChange={(next) => {
                          if (path !== null) {
                            toggle(path, next);
                          }
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs">{source.name}</span>
                        {source.isDefault ? <Badge variant="outline">default</Badge> : null}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-top">
                      {path === null ? (
                        <span className="text-muted-foreground text-xs">
                          Not materialized on this host yet
                        </span>
                      ) : (
                        <code className="break-all font-mono text-[11px] text-muted-foreground">
                          {path}
                        </code>
                      )}
                    </td>
                    <td />
                  </tr>
                );
              })}
              {custom.map((path) => (
                <tr
                  key={path}
                  className="border-b last:border-b-0"
                  data-testid="content-guard-trusted-custom"
                >
                  <td className="px-3 py-2 align-top">
                    <Switch
                      checked
                      size="sm"
                      aria-label={`Trust ${path}`}
                      onCheckedChange={(next) => toggle(path, next)}
                    />
                  </td>
                  <td className="px-3 py-2 align-top">
                    <Badge variant="secondary">manual</Badge>
                  </td>
                  <td className="px-3 py-2 align-top">
                    <code className="break-all font-mono text-[11px] text-muted-foreground">
                      {path}
                    </code>
                  </td>
                  <td className="px-3 py-2 text-right align-top">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${path}`}
                      onClick={() => toggle(path, false)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
              {sources.length === 0 && custom.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-center text-muted-foreground text-xs">
                    No sources and no manual prefixes; every tool result is screened.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={untrusted.length === 0}
          data-testid="content-guard-trust-all-sources"
          onClick={() => onChange([...paths, ...untrusted.map(normalize)])}
        >
          Trust all sources
        </Button>
        <AddPathForm paths={paths} onChange={onChange} />
      </div>
    </div>
  );
}

function AddPathForm({
  paths,
  onChange,
}: {
  paths: readonly string[];
  onChange: (next: string[]) => void;
}) {
  const [value, setValue] = useState('');
  const normalized = normalize(value);
  const duplicate = paths.some((entry) => normalize(entry) === normalized);
  const valid = normalized.length > 0 && !duplicate && paths.length < 50;

  const add = (): void => {
    if (!valid) {
      return;
    }
    onChange([...paths, normalized]);
    setValue('');
  };

  return (
    <div className="flex flex-1 items-center gap-2">
      <Input
        value={value}
        placeholder="Add a path or URL prefix"
        className="h-8 max-w-md flex-1 font-mono text-xs"
        data-testid="content-guard-trusted-path-input"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            add();
          }
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!valid}
        data-testid="content-guard-trusted-path-add"
        onClick={add}
      >
        <PlusIcon className="size-3" /> Add
      </Button>
    </div>
  );
}
