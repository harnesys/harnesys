import type {
  IssuePublic,
  IssueWorkflowRunPublic,
  WorkflowDefinition,
  WorkflowVersion,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { PlayIcon } from 'lucide-react';
import { useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import {
  listWorkflowVersions,
  startIssueWorkflowRun,
  workflowsQuery,
  workflowVersionsQueryKey,
} from '@/shared/api';
import { formatFullDate } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import {
  confirmedIssueWorkflowRunBody,
  issueWorkflowSnapshotPreview,
  newCardWorkflowIdempotencyKey,
  parseWorkflowArgs,
  workflowRunMeta,
  workflowRunOutcomeLabel,
  workflowRunResultText,
} from '../../model/issue-workflow-runs';

function outcomeClass(run: IssueWorkflowRunPublic): string {
  if (run.status === 'running') {
    return 'bg-muted text-muted-foreground';
  }
  if (run.outcome === 'completed') {
    return 'bg-status-ok/15 text-status-ok';
  }
  if (run.outcome === 'timeout') {
    return 'bg-status-warn/15 text-status-warn';
  }
  return 'bg-destructive/15 text-destructive';
}

function WorkflowRunDetails({ run }: { run: IssueWorkflowRunPublic }) {
  const result = workflowRunResultText(run.result);
  const sections = [
    run.error ? { label: 'Error', text: run.error } : null,
    result === null ? null : { label: 'Result', text: result },
  ].filter((entry): entry is { label: string; text: string } => entry !== null);
  if (sections.length === 0) {
    return null;
  }
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-[10px] text-muted-foreground hover:text-foreground">
        Details
      </summary>
      <div className="mt-1 space-y-1.5">
        {sections.map((section) => (
          <div key={section.label}>
            <div className="font-medium text-[10px] text-muted-foreground">{section.label}</div>
            <pre className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/60 p-1.5 font-mono text-[10px]">
              {section.text}
            </pre>
          </div>
        ))}
      </div>
    </details>
  );
}

function versionLabel(version: WorkflowVersion): string {
  const published = version.status === 'published' ? 'published' : 'draft';
  return `v${version.versionNumber} · ${published}`;
}

function workflowVersionLabel(versions: readonly WorkflowVersion[], versionId: string): string {
  const version = versions.find((entry) => entry.id === versionId);
  return version === undefined ? 'selected version' : versionLabel(version);
}

function workflowLabel(workflow: WorkflowDefinition): string {
  const active = workflow.activeVersion?.versionNumber ?? workflow.latestVersionNumber;
  return active === undefined || active === null ? workflow.name : `${workflow.name} · v${active}`;
}

function RunWorkflowForm({
  orgId,
  issue,
  onStarted,
}: {
  orgId: string;
  issue: IssuePublic;
  onStarted: () => void;
}) {
  const workflows = useQuery({ ...workflowsQuery(orgId), enabled: Boolean(orgId) });
  const [workflowId, setWorkflowId] = useState('');
  const [versionId, setVersionId] = useState('');
  const [argsText, setArgsText] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const published = (workflows.data ?? []).filter((workflow) => workflow.activeVersion !== null);
  const versions = useQuery({
    queryKey: workflowVersionsQueryKey(orgId, workflowId),
    queryFn: () => listWorkflowVersions(orgId, workflowId),
    enabled: Boolean(orgId) && workflowId !== '',
  });
  const publishedVersions = (versions.data ?? []).filter(
    (version) => version.status === 'published',
  );
  const parsed = parseWorkflowArgs(argsText);
  const snapshot = issueWorkflowSnapshotPreview(issue);

  const submit = async () => {
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (workflowId === '') {
      setError('Pick a published workflow.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const selected = published.find((workflow) => workflow.id === workflowId);
      const selectedVersion =
        versionId === ''
          ? 'active published version'
          : workflowVersionLabel(publishedVersions, versionId);
      const confirmed = await alert.confirm({
        title: 'Run workflow?',
        description: `Start "${selected?.name ?? workflowId}" (${selectedVersion}) on "${issue.title}". The workflow may run agents and scripts with this card's snapshot.`,
        confirmText: 'Run workflow',
        testId: 'issue-workflow-run-confirm',
      });
      if (!confirmed) {
        return;
      }
      const key = idempotencyKey ?? newCardWorkflowIdempotencyKey();
      setIdempotencyKey(key);
      const body = confirmedIssueWorkflowRunBody({
        workflowId,
        ...(versionId === '' ? {} : { versionId }),
        inputs: parsed.value,
        idempotencyKey: key,
        comment: 'always',
      });
      await startIssueWorkflowRun(orgId, issue.id, body);
      setIdempotencyKey(null);
      setArgsText('');
      setVersionId('');
      onStarted();
      toast.add({ title: 'Workflow started', type: 'success' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Workflow start failed';
      setError(message);
      toast.add({ title: 'Workflow start failed', description: message, type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card/50 p-2.5">
      <Select
        items={published.map((workflow) => ({
          value: workflow.id,
          label: workflowLabel(workflow),
        }))}
        value={workflowId || null}
        onValueChange={(value) => {
          setWorkflowId(value ? String(value) : '');
          setVersionId('');
          setIdempotencyKey(null);
        }}
      >
        <SelectTrigger size="sm" className="h-7 w-full text-xs">
          <SelectValue placeholder="Published workflow" />
        </SelectTrigger>
        <SelectContent>
          {published.map((workflow) => (
            <SelectItem key={workflow.id} value={workflow.id}>
              {workflowLabel(workflow)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {workflowId === '' ? null : (
        <Select
          items={[
            { value: '__active__', label: 'Active published version' },
            ...publishedVersions.map((version) => ({
              value: version.id,
              label: versionLabel(version),
            })),
          ]}
          value={versionId || '__active__'}
          onValueChange={(value) => {
            setVersionId(!value || value === '__active__' ? '' : String(value));
            setIdempotencyKey(null);
          }}
        >
          <SelectTrigger size="sm" className="h-7 w-full text-xs">
            <SelectValue placeholder="Version" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__active__">Active published version</SelectItem>
            {publishedVersions.map((version) => (
              <SelectItem key={version.id} value={version.id}>
                {versionLabel(version)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Textarea
        value={argsText}
        aria-label="Workflow arguments"
        aria-invalid={!parsed.ok}
        placeholder='{"args": "JSON object merged into workflow inputs"}'
        className={cn('min-h-14 w-full font-mono text-xs', !parsed.ok && 'border-destructive/50')}
        onChange={(event) => {
          setArgsText(event.target.value);
          setIdempotencyKey(null);
        }}
      />
      {parsed.ok ? null : <span className="text-[10px] text-destructive">{parsed.error}</span>}
      <div className="rounded bg-muted/40 p-1.5 font-mono text-[9px] text-muted-foreground">
        <div>issue snapshot: {snapshot.id}</div>
        <div>
          {snapshot.statusKey} · {snapshot.title}
        </div>
        <div>
          labels {snapshot.labels} · assignee {snapshot.assignee ?? 'none'}
        </div>
        {snapshot.branch ? <div>branch {snapshot.branch}</div> : null}
      </div>
      {error ? <span className="text-[10px] text-destructive">{error}</span> : null}
      <Button
        type="button"
        size="sm"
        className="h-7 w-full gap-1.5 text-xs"
        disabled={submitting || workflowId === '' || !parsed.ok}
        onClick={() => void submit()}
      >
        <PlayIcon aria-hidden="true" className="size-3.5" />
        {submitting ? 'Starting…' : 'Run workflow'}
      </Button>
    </div>
  );
}

export function IssueWorkflowRuns({
  orgId,
  issue,
  runs,
  readOnly = false,
  onChanged,
}: {
  orgId: string;
  issue: IssuePublic | null;
  runs: IssueWorkflowRunPublic[];
  readOnly?: boolean;
  onChanged: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2" data-testid="issue-workflow-runs">
      {issue !== null && !readOnly ? (
        <div className="flex flex-col gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 w-full justify-start gap-1.5 text-xs"
            onClick={() => setOpen((value) => !value)}
          >
            <PlayIcon aria-hidden="true" className="size-3.5" />
            {open ? 'Close workflow runner' : 'Run workflow'}
          </Button>
          {open ? <RunWorkflowForm orgId={orgId} issue={issue} onStarted={onChanged} /> : null}
        </div>
      ) : null}
      {runs.length === 0 ? (
        <span className="text-[10px] text-muted-foreground italic">
          No workflow runs on this card yet.
        </span>
      ) : (
        <ul className="space-y-2.5">
          {runs.map((run) => (
            <li key={run.id} className="flex flex-col gap-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-foreground">{run.workflowName ?? run.step}</span>
                <span
                  className={cn(
                    'inline-flex items-center rounded px-1 font-mono text-[10px] uppercase',
                    outcomeClass(run),
                  )}
                >
                  {workflowRunOutcomeLabel(run)}
                </span>
                {run.verdict ? (
                  <span className="rounded bg-muted px-1 font-mono text-[10px]">{run.verdict}</span>
                ) : null}
              </span>
              <span className="text-[10px] text-muted-foreground/70">
                {workflowRunMeta(run, formatFullDate(run.createdAt, timeZone)).join(' · ')}
              </span>
              <WorkflowRunDetails run={run} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
