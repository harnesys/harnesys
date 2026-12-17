import type { EvalSuiteDefinition } from '@harnesys/contracts';
import { useId } from 'react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';
import { EvalLabSuitePreview } from './eval-lab-suite-preview';

export interface SuiteOption {
  value: string;
  label: string;
}

export function EvalLabExperimentSuitePicker({
  suiteChoice,
  options,
  busy,
  presetsError,
  suitesError,
  suitePending,
  suiteError,
  previewDefinition,
  isPreset,
  hasCommands,
  commandsConfirmed,
  onSuiteChange,
  onCommandsConfirmed,
  onRetrySuite,
}: {
  suiteChoice: string;
  options: SuiteOption[];
  busy: boolean;
  presetsError: string | null;
  suitesError: string | null;
  suitePending: boolean;
  suiteError: string | null;
  previewDefinition: EvalSuiteDefinition | null;
  isPreset: boolean;
  hasCommands: boolean;
  commandsConfirmed: boolean;
  onSuiteChange: (next: string) => void;
  onCommandsConfirmed: (checked: boolean) => void;
  onRetrySuite: () => void;
}) {
  const suiteSelectId = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={suiteSelectId} className="flex min-w-60 flex-1 flex-col gap-1.5 text-sm">
          <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
            Preset or suite
          </span>
          <Select
            items={options}
            value={suiteChoice || null}
            disabled={busy || options.length === 0}
            onValueChange={(value) => {
              if (typeof value === 'string') {
                onSuiteChange(value);
              }
            }}
          >
            <SelectTrigger id={suiteSelectId} className="w-full" aria-label="Preset or suite">
              <SelectValue placeholder="Select a bundled preset or custom suite" />
            </SelectTrigger>
            <SelectContent align="start">
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      {presetsError ? (
        <p className="text-destructive text-xs">Could not load presets: {presetsError}</p>
      ) : null}
      {suitesError ? (
        <p className="text-destructive text-xs">Could not load custom suites: {suitesError}</p>
      ) : null}
      {suitePending ? (
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <Spinner className="size-4" />
          Loading suite definition…
        </div>
      ) : null}
      {suiteError ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-destructive">Could not load suite definition: {suiteError}</span>
          <Button type="button" variant="outline" size="xs" onClick={onRetrySuite}>
            Retry
          </Button>
        </div>
      ) : null}
      {previewDefinition ? (
        <EvalLabSuitePreview
          definition={previewDefinition}
          sourceLabel={isPreset ? 'bundled preset · read-only' : 'custom suite'}
        />
      ) : null}
      {hasCommands ? (
        <div className="flex items-start gap-2 rounded-lg border border-status-warn/30 bg-status-warn/10 p-3 text-sm">
          <Checkbox
            checked={commandsConfirmed}
            disabled={busy}
            aria-label="Confirm command criteria"
            onCheckedChange={(value) => onCommandsConfirmed(value === true)}
          />
          <span className="text-xs">
            I understand this suite runs command criteria via argv in a fresh workspace copy.
          </span>
        </div>
      ) : null}
    </div>
  );
}
