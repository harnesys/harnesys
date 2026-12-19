import { EVAL_MAX_REQUIREMENT_ITEM_CHARS, EVAL_MAX_REQUIREMENT_ITEMS } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { evalRunnersQuery } from '@/shared/api/eval-bench';
import { Checkbox } from '@/shared/ui/checkbox';
import type { EditableRequirements, EditableSuiteDraft } from '../model/suite-draft-types';
import { FieldLabel } from './suite-field-label';
import { SuiteListField } from './suite-list-field';

export function SuiteRequirementsEditor({
  orgId,
  draft,
  onChange,
}: {
  orgId: string;
  draft: EditableSuiteDraft;
  onChange: (next: EditableSuiteDraft) => void;
}) {
  const runners = useQuery({
    ...evalRunnersQuery(orgId),
    enabled: Boolean(orgId),
  });
  const workspaceId = useId();
  const runnerSuggestions = (runners.data?.runners ?? []).map((runner) => runner.id);
  const updateRequirements = (patch: Partial<EditableRequirements>) => {
    onChange({ ...draft, requirements: { ...draft.requirements, ...patch } });
  };
  const casesWithWorkspace = draft.cases.some((item) => item.workspaceKind !== 'none');

  return (
    <div className="flex flex-col gap-4" data-testid="suite-requirements-editor">
      <p className="text-muted-foreground text-sm">
        Declare which capabilities this suite expects. These values are stored with the suite and
        shown in previews, exports and experiment setup.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Required tools</FieldLabel>
          <SuiteListField
            value={draft.requirements.tools}
            onChange={(tools) => updateRequirements({ tools })}
            placeholder="tool-a, tool-b"
            maxItems={EVAL_MAX_REQUIREMENT_ITEMS}
            ariaLabel="Required tools"
          />
          <span className="text-muted-foreground text-xs">Up to 64 ids.</span>
        </div>
        <div className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Required skills</FieldLabel>
          <SuiteListField
            value={draft.requirements.skills}
            onChange={(skills) => updateRequirements({ skills })}
            placeholder="issue-ops"
            maxItems={EVAL_MAX_REQUIREMENT_ITEMS}
            ariaLabel="Required skills"
          />
          <span className="text-muted-foreground text-xs">Up to 64 ids.</span>
        </div>
        <div className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Required runner ids</FieldLabel>
          <SuiteListField
            value={draft.requirements.runnerIds}
            onChange={(runnerIds) => updateRequirements({ runnerIds })}
            placeholder="harness-agent"
            suggestions={runnerSuggestions}
            maxItems={EVAL_MAX_REQUIREMENT_ITEMS}
            ariaLabel="Required runner ids"
          />
          <span className="text-muted-foreground text-xs">
            Each id up to {EVAL_MAX_REQUIREMENT_ITEM_CHARS} characters.
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 text-sm">
          <Checkbox
            id={workspaceId}
            checked={draft.requirements.workspace}
            onCheckedChange={(value) => updateRequirements({ workspace: value === true })}
            aria-label="Requires workspace fixture"
          />
          <label htmlFor={workspaceId}>Requires a workspace</label>
        </div>
        {casesWithWorkspace && !draft.requirements.workspace ? (
          <span className="text-status-warn text-xs">
            Some cases define a workspace. Enable this if the suite as a whole requires one.
          </span>
        ) : null}
        {!casesWithWorkspace && draft.requirements.workspace ? (
          <span className="text-muted-foreground text-xs">
            No case currently defines a workspace. Cases can still run without one.
          </span>
        ) : null}
      </div>
    </div>
  );
}
