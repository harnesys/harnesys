import { EVAL_GRADER_KINDS, type EvalGraderKind } from '@harnesys/contracts';
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import { useId } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type {
  EditablePassRule,
  EditableScoring,
  EditableSuiteDraft,
} from '../model/suite-draft-types';
import { FieldLabel } from './suite-field-label';
import { SuiteJudgeModelFields } from './suite-judge-model-fields';

const PASS_RULE_OPTIONS: Array<{ value: EditablePassRule; label: string; hint: string }> = [
  {
    value: 'all_required',
    label: 'All required checks must pass',
    hint: 'A trial passes when every check marked as required passes.',
  },
  {
    value: 'weighted_threshold',
    label: 'Weighted score meets threshold',
    hint: 'A trial passes when the weighted score of its checks reaches the threshold.',
  },
];

const GRADER_LABELS: Record<EvalGraderKind, string> = {
  human: 'Human',
  checker: 'Checker',
  judge: 'Judge',
};

const GRADER_HINTS: Record<EvalGraderKind, string> = {
  human: 'Manual review scores',
  checker: 'Deterministic checks and commands',
  judge: 'LLM rubric grading',
};

export function SuiteScoringEditor({
  orgId,
  draft,
  onChange,
}: {
  orgId: string;
  draft: EditableSuiteDraft;
  onChange: (next: EditableSuiteDraft) => void;
}) {
  const passRuleId = useId();
  const thresholdId = useId();
  const updateScoring = (patch: Partial<EditableScoring>) => {
    onChange({ ...draft, scoring: { ...draft.scoring, ...patch } });
  };

  const selectedPassRule =
    PASS_RULE_OPTIONS.find((option) => option.value === draft.scoring.passRule) ??
    PASS_RULE_OPTIONS[0];

  const togglePrecedence = (kind: EvalGraderKind, checked: boolean) => {
    if (checked) {
      if (draft.scoring.precedence.includes(kind)) {
        return;
      }
      updateScoring({ precedence: [...draft.scoring.precedence, kind] });
      return;
    }
    if (draft.scoring.precedence.length <= 1) {
      return;
    }
    updateScoring({
      precedence: draft.scoring.precedence.filter((item) => item !== kind),
    });
  };

  const movePrecedence = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.scoring.precedence.length) {
      return;
    }
    const next = [...draft.scoring.precedence];
    const item = next[index];
    const swap = next[target];
    if (!item || !swap) {
      return;
    }
    next[index] = swap;
    next[target] = item;
    updateScoring({ precedence: next });
  };

  const excludedGraders = EVAL_GRADER_KINDS.filter(
    (kind) => !draft.scoring.precedence.includes(kind),
  );

  return (
    <div className="flex flex-col gap-5" data-testid="suite-scoring-editor">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Pass rule</FieldLabel>
          <Select
            items={PASS_RULE_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
            }))}
            value={draft.scoring.passRule}
            onValueChange={(value) => {
              if (value === 'all_required' || value === 'weighted_threshold') {
                updateScoring({
                  passRule: value,
                  passThreshold: value === 'all_required' ? '' : draft.scoring.passThreshold,
                });
              }
            }}
          >
            <SelectTrigger id={passRuleId} className="w-full" aria-label="Pass rule">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {PASS_RULE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-xs">{selectedPassRule?.hint}</span>
        </div>
        {draft.scoring.passRule === 'weighted_threshold' ? (
          <label htmlFor={thresholdId} className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>Pass threshold (0–1)</FieldLabel>
            <Input
              id={thresholdId}
              type="number"
              min={0}
              max={1}
              step="0.01"
              value={draft.scoring.passThreshold}
              onChange={(event) => updateScoring({ passThreshold: event.target.value })}
              placeholder="0.7"
            />
            <span className="text-muted-foreground text-xs">
              Trials scoring at or above this value pass.
            </span>
          </label>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <FieldLabel>Grader precedence (highest first)</FieldLabel>
        <div className="flex flex-col gap-1.5">
          {draft.scoring.precedence.map((kind, index) => (
            <div
              key={kind}
              className="flex items-center gap-2 rounded-lg border bg-card/60 px-2.5 py-1.5 text-sm"
            >
              <Checkbox
                checked
                onCheckedChange={(value) => togglePrecedence(kind, value === true)}
                disabled={draft.scoring.precedence.length <= 1}
                aria-label={`Use ${GRADER_LABELS[kind]} grader`}
              />
              <span className="font-medium">{GRADER_LABELS[kind]}</span>
              <span className="text-muted-foreground text-xs">{GRADER_HINTS[kind]}</span>
              {index === 0 ? (
                <Badge variant="outline" className="ml-auto text-muted-foreground">
                  highest
                </Badge>
              ) : (
                <span className="ml-auto" />
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title={`Move ${GRADER_LABELS[kind]} up`}
                aria-label={`Move ${GRADER_LABELS[kind]} up`}
                disabled={index === 0}
                onClick={() => movePrecedence(index, -1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title={`Move ${GRADER_LABELS[kind]} down`}
                aria-label={`Move ${GRADER_LABELS[kind]} down`}
                disabled={index === draft.scoring.precedence.length - 1}
                onClick={() => movePrecedence(index, 1)}
              >
                <ArrowDownIcon />
              </Button>
            </div>
          ))}
        </div>
        {excludedGraders.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 pt-0.5">
            <span className="text-muted-foreground text-xs">Add grader:</span>
            {excludedGraders.map((kind) => (
              <div key={kind} className="flex items-center gap-1.5 text-sm">
                <Checkbox
                  id={`${passRuleId}-grader-${kind}`}
                  checked={false}
                  onCheckedChange={(value) => togglePrecedence(kind, value === true)}
                  aria-label={`Use ${GRADER_LABELS[kind]} grader`}
                />
                <label htmlFor={`${passRuleId}-grader-${kind}`}>{GRADER_LABELS[kind]}</label>
              </div>
            ))}
          </div>
        ) : null}
        <span className="text-muted-foreground text-xs">
          When several graders scored the same check, the effective score uses the first available
          one in this list.
        </span>
      </div>

      <SuiteJudgeModelFields orgId={orgId} scoring={draft.scoring} onChange={updateScoring} />
    </div>
  );
}
