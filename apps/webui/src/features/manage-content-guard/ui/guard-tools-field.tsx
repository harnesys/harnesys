import type { GuardToolMode, OrgTool } from '@harnesys/contracts';
import { XIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

export function GuardToolsField({
  mode,
  names,
  tools,
  onChange,
  testId,
}: {
  mode: GuardToolMode;
  names: readonly string[];
  tools: readonly OrgTool[];
  onChange: (next: string[]) => void;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = new Set(names);
  const needle = query.trim().toLowerCase();
  const available = tools.filter(
    (tool) =>
      !selected.has(tool.name) &&
      (needle === '' ||
        tool.name.toLowerCase().includes(needle) ||
        tool.description.toLowerCase().includes(needle)),
  );

  const add = (name: string): void => {
    onChange([...names, name]);
    setQuery('');
    setOpen(false);
  };

  return (
    <div className="flex w-full flex-col items-end gap-2" data-testid={testId}>
      <div className="flex w-full flex-wrap justify-start gap-1.5">
        {names.length === 0 ? (
          <span className="text-muted-foreground text-xs">
            {mode === 'only'
              ? 'No tool is screened until you add one.'
              : 'Every tool result is screened.'}
          </span>
        ) : (
          names.map((name) => (
            <Badge key={name} variant="secondary" className="gap-1 font-mono">
              {name}
              <button
                type="button"
                aria-label={`Remove ${name}`}
                className="cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                data-testid={`${testId}-remove-${name}`}
                onClick={() => onChange(names.filter((entry) => entry !== name))}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))
        )}
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button type="button" variant="outline" size="sm" />}>
          Add tool
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 p-2">
          <Input
            autoFocus
            value={query}
            placeholder="Search tools"
            className="mb-2 h-8"
            data-testid={`${testId}-search`}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="flex max-h-64 flex-col overflow-auto">
            {available.length === 0 ? (
              <p className="px-2 py-1.5 text-muted-foreground text-xs">No matching tools.</p>
            ) : (
              available.map((tool) => (
                <button
                  key={tool.name}
                  type="button"
                  data-testid={`${testId}-option-${tool.name}`}
                  className="flex cursor-pointer flex-col items-start rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-accent"
                  onClick={() => add(tool.name)}
                >
                  <span className="font-mono text-xs">{tool.name}</span>
                  <span className="line-clamp-1 text-muted-foreground text-xs">
                    {tool.description}
                  </span>
                </button>
              ))
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
