import { type GuardRuleOverride, isValidGuardPattern } from '@harnesys/contracts';
import { CheckIcon, PencilIcon, RotateCcwIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';

export interface ResolvedRule {
  id: string;
  label: string;
  pattern: string;
}

export function RuleRow({
  rule,
  enabled,
  custom = false,
  overridden,
  onToggle,
  onSave,
  onReset,
  onRemove,
}: {
  rule: ResolvedRule;
  enabled: boolean;
  custom?: boolean;
  overridden: boolean;
  onToggle: (next: boolean) => void;
  onSave: (override: GuardRuleOverride) => void;
  onReset?: () => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(rule.label);
  const [pattern, setPattern] = useState(rule.pattern);
  const valid = label.trim().length > 0 && isValidGuardPattern(pattern);

  const start = (): void => {
    setLabel(rule.label);
    setPattern(rule.pattern);
    setEditing(true);
  };
  const save = (): void => {
    if (!valid) {
      return;
    }
    onSave({ label: label.trim(), pattern });
    setEditing(false);
  };

  return (
    <tr
      className="border-b transition-colors last:border-b-0 hover:bg-muted/30"
      data-testid={`content-guard-rule-${rule.id}`}
    >
      <td className="px-3 py-2 align-top">
        <Switch
          checked={enabled}
          size="sm"
          aria-label={`Enable ${rule.id}`}
          onCheckedChange={onToggle}
        />
      </td>
      <td className="px-3 py-2 align-top">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="font-mono font-normal">
            {rule.id}
          </Badge>
          {custom ? <Badge variant="outline">custom</Badge> : null}
          {!custom && overridden ? <Badge variant="outline">edited</Badge> : null}
        </div>
      </td>
      <td className="px-3 py-2 align-top">
        {editing ? (
          <Input
            value={label}
            className="h-8 text-xs"
            data-testid={`content-guard-rule-label-${rule.id}`}
            onChange={(event) => setLabel(event.target.value)}
          />
        ) : (
          <span className="text-muted-foreground text-xs">{rule.label}</span>
        )}
      </td>
      <td className="px-3 py-2 align-top">
        {editing ? (
          <Input
            value={pattern}
            className="h-8 font-mono text-xs"
            data-testid={`content-guard-rule-pattern-${rule.id}`}
            onChange={(event) => setPattern(event.target.value)}
          />
        ) : (
          <code className="break-all font-mono text-[11px] text-muted-foreground">
            {rule.pattern}
          </code>
        )}
      </td>
      <td className="px-3 py-2 text-right align-top">
        <div className="flex justify-end gap-0.5">
          {editing ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Save ${rule.id}`}
                disabled={!valid}
                onClick={save}
              >
                <CheckIcon className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Cancel editing ${rule.id}`}
                onClick={() => setEditing(false)}
              >
                <XIcon className="size-3.5" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Edit ${rule.id}`}
                data-testid={`content-guard-rule-edit-${rule.id}`}
                onClick={start}
              >
                <PencilIcon className="size-3.5" />
              </Button>
              {onReset === undefined || !overridden ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Reset ${rule.id}`}
                  onClick={onReset}
                >
                  <RotateCcwIcon className="size-3.5" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${rule.id}`}
                data-testid={`content-guard-rule-delete-${rule.id}`}
                onClick={onRemove}
              >
                <Trash2Icon className="size-3.5" />
              </Button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
