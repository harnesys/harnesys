import type { RuleAction, WorkflowDefinition } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { listWorkflowVersions, workflowsQuery, workflowVersionsQueryKey } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import {
  parseVerdictTokens,
  type RunWorkflowAction,
  type ScriptCommentMode,
  type ScriptPhase,
} from '../model/rule-scripts';
import { ACTIVE_WORKFLOW_VERSION, workflowVersionSelection } from '../model/rule-workflow-versions';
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

function workflowLabel(workflow: WorkflowDefinition): string {
  const active = workflow.activeVersion?.versionNumber ?? workflow.latestVersionNumber;
  return active === undefined || active === null ? workflow.name : `${workflow.name} · v${active}`;
}

export function RunWorkflowControls({
  action,
  orgId,
  onPatch,
}: {
  action: RunWorkflowAction;
  orgId: string;
  onPatch: (action: RuleAction) => void;
}) {
  const workflows = useQuery({ ...workflowsQuery(orgId), enabled: Boolean(orgId) });
  const list = (workflows.data ?? []).filter((workflow) => workflow.activeVersion !== null);
  const workflowSelected = list.some((workflow) => workflow.id === action.workflowId);
  const workflowUnavailable =
    workflows.isSuccess && action.workflowId.length > 0 && !workflowSelected;
  const workflowItems = list.map((workflow) => ({
    value: workflow.id,
    label: workflowLabel(workflow),
  }));
  if (workflowUnavailable) {
    workflowItems.push({
      value: action.workflowId,
      label: 'Unavailable or unpublished workflow',
    });
  }
  const versions = useQuery({
    queryKey: workflowVersionsQueryKey(orgId, action.workflowId),
    queryFn: () => listWorkflowVersions(orgId, action.workflowId),
    enabled: Boolean(orgId) && workflowSelected,
  });
  let versionState: 'pending' | 'error' | 'ready' = 'pending';
  if (workflowUnavailable) {
    versionState = 'ready';
  } else if (versions.isError) {
    versionState = 'error';
  } else if (versions.isSuccess) {
    versionState = 'ready';
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <ScriptStepInput
          step={action.step}
          label="Workflow step"
          className="w-32 shrink-0"
          onCommit={(step) => onPatch({ ...action, step })}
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
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {list.length > 0 ? (
          <Select
            items={workflowItems}
            value={action.workflowId}
            onValueChange={(value) =>
              value && onPatch({ ...action, workflowId: String(value), workflowVersion: undefined })
            }
          >
            <SelectTrigger
              size="sm"
              className={cn(
                'h-7 min-w-0 flex-1 text-xs',
                workflowUnavailable && 'border-destructive/50',
              )}
              aria-invalid={workflowUnavailable}
            >
              <SelectValue placeholder="Published workflow" />
            </SelectTrigger>
            <SelectContent>
              {workflowItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            value={action.workflowId}
            aria-label="Workflow id"
            placeholder="Published workflow id"
            className="h-7 min-w-0 flex-1 font-mono text-xs"
            onChange={(event) =>
              onPatch({
                ...action,
                workflowId: event.target.value.trim(),
                workflowVersion: undefined,
              })
            }
          />
        )}
        <WorkflowVersionSelect
          versions={versions.data ?? []}
          state={versionState}
          version={action.workflowVersion}
          onCommit={(workflowVersion) =>
            onPatch({
              ...action,
              ...(workflowVersion === undefined
                ? { workflowVersion: undefined }
                : { workflowVersion }),
            })
          }
        />
      </div>
      {workflowUnavailable ? (
        <span
          className="text-[10px] text-destructive"
          data-testid="board-rule-workflow-unavailable"
        >
          This workflow is missing or unpublished. Pick a published workflow.
        </span>
      ) : null}
      <WorkflowArgsInput
        args={action.args}
        onCommit={(args) =>
          onPatch({ ...action, ...(args === undefined ? { args: undefined } : { args }) })
        }
      />
      <WorkflowVerdictsInput
        verdicts={action.verdicts ?? []}
        onCommit={(verdicts) => onPatch({ ...action, verdicts })}
      />
    </div>
  );
}

function WorkflowVersionSelect({
  versions,
  state,
  version,
  onCommit,
}: {
  versions: Parameters<typeof workflowVersionSelection>[0];
  state: Parameters<typeof workflowVersionSelection>[2];
  version: number | undefined;
  onCommit: (version: number | undefined) => void;
}) {
  const { options, missing } = workflowVersionSelection(versions, version, state);
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <Select
        items={options}
        value={version === undefined ? ACTIVE_WORKFLOW_VERSION : String(version)}
        onValueChange={(value) => {
          if (!value) {
            return;
          }
          const next = String(value);
          onCommit(next === ACTIVE_WORKFLOW_VERSION ? undefined : Number(next));
        }}
        aria-label="Workflow version"
      >
        <SelectTrigger
          size="sm"
          className={cn('h-7 w-32 shrink-0 text-xs', missing && 'border-destructive/50')}
          aria-invalid={missing}
          title="Published workflow version; Active uses the active published version at fire time"
        >
          <SelectValue placeholder="Active version" />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {missing ? (
        <span className="text-[10px] text-destructive">
          Version {version} is not published. Pick a published version or Active version.
        </span>
      ) : null}
      {state === 'error' ? (
        <span className="text-[10px] text-destructive">Could not load workflow versions.</span>
      ) : null}
    </div>
  );
}

function WorkflowArgsInput({
  args,
  onCommit,
}: {
  args: Record<string, unknown> | undefined;
  onCommit: (args: Record<string, unknown> | undefined) => void;
}) {
  const initial = args === undefined ? '' : JSON.stringify(args, null, 2);
  const [draft, setDraft] = useState(initial);
  useEffect(() => {
    setDraft(args === undefined ? '' : JSON.stringify(args, null, 2));
  }, [args]);
  const parsed = parseArgs(draft);
  const valid = parsed !== 'invalid';
  const commit = () => {
    if (!valid) {
      return;
    }
    if (parsed === undefined) {
      if (args !== undefined) {
        onCommit(undefined);
      }
      return;
    }
    if (JSON.stringify(parsed) !== JSON.stringify(args ?? {})) {
      onCommit(parsed);
    }
  };
  return (
    <Textarea
      value={draft}
      aria-label="Workflow arguments"
      aria-invalid={!valid}
      placeholder='{"args": "JSON object merged into workflow inputs"}'
      title="Optional JSON object passed as args alongside the issue snapshot"
      className={cn('min-h-12 w-full font-mono text-xs', !valid && 'border-destructive/50')}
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

function parseArgs(text: string): Record<string, unknown> | undefined | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') {
    return undefined;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return 'invalid';
    }
    return parsed as Record<string, unknown>;
  } catch {
    return 'invalid';
  }
}

function WorkflowVerdictsInput({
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
      aria-label="Workflow verdicts"
      aria-invalid={parsed === null}
      placeholder="verdicts (optional), comma separated"
      title="Lowercase tokens the workflow result verdict must match; branch on them with workflow_settled verdicts"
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
