import type { RuleAction, TriggerScript } from '@harnesys/contracts';
import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import {
  parseVerdictTokens,
  type RunScriptAction,
  type ScriptCommentMode,
  type ScriptPhase,
} from '../model/rule-scripts';
import { ScriptStepInput } from './board-rule-script-step-input';

const PHASE_ITEMS = [
  { value: 'gate', label: 'Gate' },
  { value: 'effect', label: 'Side effect' },
];

const COMMENT_ITEMS = [
  { value: 'always', label: 'Always' },
  { value: 'on_failure', label: 'On failure' },
  { value: 'never', label: 'Never' },
];

export function RunScriptControls({
  action,
  onPatch,
}: {
  action: RunScriptAction;
  onPatch: (action: RuleAction) => void;
}) {
  const patchScript = (patch: Partial<TriggerScript>) =>
    onPatch({ ...action, script: { ...action.script, ...patch } });
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <ScriptStepInput
          step={action.step}
          className="w-32 shrink-0"
          onCommit={(step) => onPatch({ ...action, step })}
        />
        <ScriptTimeoutInput
          timeoutS={action.script.timeoutS}
          onCommit={(timeoutS) => patchScript({ timeoutS })}
        />
        <Select
          items={PHASE_ITEMS}
          value={action.phase ?? 'gate'}
          onValueChange={(value) =>
            value && onPatch({ ...action, phase: String(value) as ScriptPhase })
          }
        >
          <SelectTrigger size="sm" className="h-7 w-28 shrink-0 text-xs">
            <SelectValue placeholder="Phase" />
          </SelectTrigger>
          <SelectContent>
            {PHASE_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          items={COMMENT_ITEMS}
          value={action.comment ?? 'always'}
          onValueChange={(value) =>
            value && onPatch({ ...action, comment: String(value) as ScriptCommentMode })
          }
        >
          <SelectTrigger size="sm" className="h-7 w-28 shrink-0 text-xs">
            <SelectValue placeholder="Comment" />
          </SelectTrigger>
          <SelectContent>
            {COMMENT_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ScriptCommandInput
        command={action.script.command}
        onCommit={(command) => patchScript({ command })}
      />
      <ScriptVerdictsInput
        verdicts={action.verdicts ?? []}
        onCommit={(verdicts) => onPatch({ ...action, verdicts })}
      />
    </div>
  );
}

function ScriptTimeoutInput({
  timeoutS,
  onCommit,
}: {
  timeoutS: number;
  onCommit: (timeoutS: number) => void;
}) {
  const [draft, setDraft] = useState(String(timeoutS));
  useEffect(() => {
    setDraft(String(timeoutS));
  }, [timeoutS]);
  const trimmed = draft.trim();
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= 3600;
  const commit = () => {
    if (valid && parsed !== timeoutS) {
      onCommit(parsed);
    }
  };
  return (
    <Input
      type="number"
      min={1}
      max={3600}
      value={draft}
      aria-label="Timeout seconds"
      aria-invalid={!valid}
      title="Timeout in seconds (1-3600)"
      className={cn('h-7 w-20 shrink-0 text-xs', !valid && 'border-destructive/50')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function ScriptCommandInput({
  command,
  onCommit,
}: {
  command: string;
  onCommit: (command: string) => void;
}) {
  const [draft, setDraft] = useState(command);
  useEffect(() => {
    setDraft(command);
  }, [command]);
  const trimmed = draft.trim();
  const valid = trimmed.length > 0 && trimmed.length <= 8000;
  const commit = () => {
    if (valid && trimmed !== command) {
      onCommit(trimmed);
    }
  };
  return (
    <Textarea
      value={draft}
      aria-label="Script command"
      aria-invalid={!valid}
      placeholder={'echo \'{"verdict":"pass"}\''}
      className={cn('min-h-14 w-full font-mono text-xs', !valid && 'border-destructive/50')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function ScriptVerdictsInput({
  verdicts,
  onCommit,
}: {
  verdicts: string[];
  onCommit: (verdicts: string[] | undefined) => void;
}) {
  const [draft, setDraft] = useState(verdicts.join(', '));
  useEffect(() => {
    setDraft(verdicts.join(', '));
  }, [verdicts]);
  const parsed = parseVerdictTokens(draft, { allowEmpty: true });
  const commit = () => {
    if (parsed === null) {
      return;
    }
    const unchanged =
      parsed.length === verdicts.length &&
      parsed.every((token, index) => token === verdicts[index]);
    if (!unchanged) {
      onCommit(parsed.length > 0 ? parsed : undefined);
    }
  };
  return (
    <Input
      value={draft}
      aria-label="Script verdicts"
      placeholder="verdicts (optional), comma separated"
      title="Lowercase tokens, comma separated (letters, digits, _ and -)"
      aria-invalid={parsed === null}
      className={cn('h-7 w-full font-mono text-xs', parsed === null && 'border-destructive/50')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
