import { EVAL_GRADER_KINDS, EVAL_MAX_REPEATS, type EvalGraderKind } from '@harnesys/contracts';
import { useId } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type {
  EditablePassRule,
  EditableRequirements,
  EditableScoring,
  EditableSuiteDraft,
} from '../model/suite-draft-types';

const PASS_RULE_OPTIONS: Array<{ value: EditablePassRule; label: string }> = [
  { value: 'all_required', label: 'All required criteria must pass' },
  { value: 'weighted_threshold', label: 'Weighted score threshold' },
];

const REPEAT_OPTIONS = Array.from({ length: EVAL_MAX_REPEATS }, (_, index) => {
  const value = String(index + 1);
  return { value, label: value === '1' ? '1 repeat' : `${value} repeats` };
});

const GRADER_LABELS: Record<EvalGraderKind, string> = {
  human: 'Human',
  checker: 'Checker',
  judge: 'Judge',
};

function FieldLabel({ children }: { children: string }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {children}
    </span>
  );
}

export function SuiteSettingsEditor({
  draft,
  onChange,
}: {
  draft: EditableSuiteDraft;
  onChange: (next: EditableSuiteDraft) => void;
}) {
  const nameId = useId();
  const descriptionId = useId();
  const tagsId = useId();
  const repeatsId = useId();
  const passRuleId = useId();
  const thresholdId = useId();
  const providerId = useId();
  const modelId = useId();
  const toolsId = useId();
  const skillsId = useId();
  const runnerIdsId = useId();

  const updateScoring = (patch: Partial<EditableScoring>) => {
    onChange({ ...draft, scoring: { ...draft.scoring, ...patch } });
  };
  const updateRequirements = (patch: Partial<EditableRequirements>) => {
    onChange({ ...draft, requirements: { ...draft.requirements, ...patch } });
  };
  const togglePrecedence = (kind: EvalGraderKind, checked: boolean) => {
    const selected = new Set(draft.scoring.precedence);
    if (checked) {
      selected.add(kind);
    } else {
      selected.delete(kind);
    }
    updateScoring({
      precedence: EVAL_GRADER_KINDS.filter((item) => selected.has(item)),
    });
  };

  return (
    <Card data-testid="suite-settings-editor">
      <CardHeader>
        <CardTitle>Suite settings</CardTitle>
        <p className="text-muted-foreground text-sm">
          Metadata, default repeats, scoring config, and org requirements for running this suite.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <label htmlFor={nameId} className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>Name</FieldLabel>
            <Input
              id={nameId}
              value={draft.name}
              onChange={(event) => onChange({ ...draft, name: event.target.value })}
              placeholder="Suite name"
              maxLength={120}
            />
          </label>
          <label htmlFor={repeatsId} className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>Default repeats</FieldLabel>
            <Select
              items={REPEAT_OPTIONS}
              value={draft.defaultRepeats}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  onChange({ ...draft, defaultRepeats: value });
                }
              }}
            >
              <SelectTrigger id={repeatsId} className="w-36" aria-label="Default repeats">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                {REPEAT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>
        <label htmlFor={descriptionId} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Description</FieldLabel>
          <Textarea
            id={descriptionId}
            value={draft.description}
            onChange={(event) => onChange({ ...draft, description: event.target.value })}
            className="max-h-40 min-h-20"
            maxLength={4000}
            placeholder="What this suite evaluates and how to interpret it"
          />
        </label>
        <label htmlFor={tagsId} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Tags (comma-separated, max 20)</FieldLabel>
          <Input
            id={tagsId}
            value={draft.tags}
            onChange={(event) => onChange({ ...draft, tags: event.target.value })}
            placeholder="text, format, deterministic"
          />
        </label>

        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-sm">Scoring config</span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label htmlFor={passRuleId} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Pass rule</FieldLabel>
              <Select
                items={PASS_RULE_OPTIONS}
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
            </label>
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
              </label>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <FieldLabel>Grader precedence (highest first)</FieldLabel>
            <div className="flex flex-wrap gap-3">
              {EVAL_GRADER_KINDS.map((kind) => (
                <div key={kind} className="flex items-center gap-1.5 text-sm">
                  <Checkbox
                    checked={draft.scoring.precedence.includes(kind)}
                    onCheckedChange={(value) => togglePrecedence(kind, value === true)}
                    aria-label={`Use ${GRADER_LABELS[kind]} grader`}
                  />
                  {GRADER_LABELS[kind]}
                </div>
              ))}
            </div>
            <span className="text-muted-foreground text-xs">
              Effective score picks the highest-precedence available grader per criterion.
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label htmlFor={providerId} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Judge model provider (optional)</FieldLabel>
              <Input
                id={providerId}
                value={draft.scoring.judgeProviderId}
                onChange={(event) => updateScoring({ judgeProviderId: event.target.value })}
                placeholder="Provider id"
              />
            </label>
            <label htmlFor={modelId} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Judge model id (optional)</FieldLabel>
              <Input
                id={modelId}
                value={draft.scoring.judgeModelId}
                onChange={(event) => updateScoring({ judgeModelId: event.target.value })}
                placeholder="Model id"
              />
            </label>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <span className="font-medium text-sm">Requirements</span>
          <div className="grid gap-3 md:grid-cols-3">
            <label htmlFor={toolsId} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Required tools</FieldLabel>
              <Input
                id={toolsId}
                value={draft.requirements.tools}
                onChange={(event) => updateRequirements({ tools: event.target.value })}
                placeholder="tool-a, tool-b"
              />
            </label>
            <label htmlFor={skillsId} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Required skills</FieldLabel>
              <Input
                id={skillsId}
                value={draft.requirements.skills}
                onChange={(event) => updateRequirements({ skills: event.target.value })}
                placeholder="issue-ops"
              />
            </label>
            <label htmlFor={runnerIdsId} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Required runner ids</FieldLabel>
              <Input
                id={runnerIdsId}
                value={draft.requirements.runnerIds}
                onChange={(event) => updateRequirements({ runnerIds: event.target.value })}
                placeholder="harness-agent"
              />
            </label>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={draft.requirements.workspace}
              onCheckedChange={(value) => updateRequirements({ workspace: value === true })}
              aria-label="Requires workspace fixture"
            />
            Requires a workspace fixture
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
