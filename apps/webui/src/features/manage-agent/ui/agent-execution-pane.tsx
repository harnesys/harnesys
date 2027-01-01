// biome-ignore-all lint/style/noExcessiveLinesPerFile: execution settings pane keeps profile, engine and workspace controls together
import type { Source, WorkspaceRef } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  CheckIcon,
  ChevronDownIcon,
  CloudIcon,
  FolderGit2Icon,
  FolderIcon,
  FolderSearchIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import type { Agent } from '@/entities/agent';
import { executionProfilesQuery, LOCAL_EXECUTION_PROFILE_ID } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { listSources } from '@/shared/api/sources';
import { Field, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SubfolderInput } from '@/shared/ui/subfolder-input';
import { FolderBrowserDialog } from '@/widgets/folder-browser';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import type { AgentToolsDraft } from '../model/agent-tools-payload';
import type { PackAssignmentMap } from '../model/draft-overrides';
import { AgentHarnessFields } from './agent-harness-fields';
import { AgentSandboxPolicyField } from './agent-sandbox-policy-field';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

interface AgentExecutionPaneProps {
  form: AgentFieldsForm;
  activeAgent: Agent | null;
  capabilities?: PackAssignmentMap;
  tools?: AgentToolsDraft;
}

interface SourceRootOption {
  sourceId: string;
  name: string;
  path: string | null;
  source: Source;
}

type SourceWithPath = Source & { path?: string | null };

function sourcePathOf(source: Source): string | null {
  return (source as SourceWithPath).path ?? null;
}

export function AgentExecutionPane({
  form,
  activeAgent,
  capabilities = {},
  tools,
}: AgentExecutionPaneProps) {
  const orgId = getActiveOrgId() ?? activeAgent?.orgId ?? '';
  const { data: profiles } = useQuery(executionProfilesQuery(orgId));
  const overrideProfileId = useWatch({ control: form.control, name: 'executionProfileId' });
  const engineKind = useWatch({ control: form.control, name: 'engineKind' });
  const defaultProfileId = profiles?.defaultProfileId ?? null;
  const ownProfileId = overrideProfileId ?? null;
  const effectiveProfileId = ownProfileId ?? defaultProfileId;
  const effectiveProfile = profiles?.items.find((item) => item.id === effectiveProfileId);
  const selectedBy = ownProfileId ? 'agent' : 'organization';
  const sourcesQuery = useQuery({
    queryKey: ['sources', orgId] as const,
    queryFn: () => listSources(orgId),
    enabled: Boolean(orgId),
  });
  const sources = sourcesQuery.data?.sources ?? [];
  const sourceOptions: SourceRootOption[] = sources.map((source) => ({
    sourceId: source.id,
    name: source.name,
    path: sourcePathOf(source),
    source,
  }));

  return (
    <div className="flex flex-col gap-4">
      <Controller
        control={form.control}
        name="engineKind"
        render={({ field }) => (
          <Field>
            <FieldLabel>Agent engine</FieldLabel>
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger data-testid="agent-engine-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="graph">Harnesys graph engine</SelectItem>
                <SelectItem value="harness">External harness</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        )}
      />
      {engineKind === 'harness' ? (
        <AgentHarnessFields
          form={form}
          orgId={orgId}
          agentId={activeAgent?.id && activeAgent.id !== '' ? activeAgent.id : null}
          capabilities={capabilities}
          tools={tools}
        />
      ) : null}
      <div className="text-sm">
        <p className="text-muted-foreground">Effective execution profile</p>
        <p className="font-medium">{effectiveProfile?.name ?? '—'}</p>
        <p className="text-muted-foreground text-xs">
          {selectedBy === 'agent'
            ? 'Selected by this agent'
            : `Inherited from organization${defaultProfileId ? '' : ' (none set)'}`}
        </p>
        {effectiveProfile ? (
          <p className="text-muted-foreground text-xs">
            {effectiveProfile.isolation === 'container' ? 'Container' : 'Host'} isolation ·{' '}
            {effectiveProfile.nodeIds.length}{' '}
            {effectiveProfile.nodeIds.length === 1 ? 'host' : 'hosts'} in profile
          </p>
        ) : null}
      </div>
      <Controller
        control={form.control}
        name="executionProfileId"
        render={({ field }) => (
          <Field>
            <FieldLabel>Agent profile override</FieldLabel>
            <Select
              value={field.value ?? ''}
              onValueChange={(value) => field.onChange(value || null)}
            >
              <SelectTrigger data-testid="agent-execution-profile">
                <SelectValue placeholder="Inherit from organization" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Inherit from organization</SelectItem>
                {profiles?.items.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id}>
                    {profile.name}
                    {profile.isDefault ? ' (default)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      />
      {effectiveProfileId === LOCAL_EXECUTION_PROFILE_ID && (
        <p className="text-muted-foreground text-xs">
          Local profile runs only on the relay. A file rule pinned to another node needs a profile
          that includes it.
        </p>
      )}
      <AgentSandboxPolicyField form={form} effectiveProfile={effectiveProfile} />
      <DefaultWorkspaceField form={form} orgId={orgId} sourceOptions={sourceOptions} />
      <Controller
        control={form.control}
        name="maxConcurrentRuns"
        render={({ field, fieldState }) => (
          <Field className="gap-1.5" data-invalid={fieldState.invalid || undefined}>
            <FieldLabel htmlFor="agent-maxConcurrentRuns">Concurrent runs</FieldLabel>
            <Input
              id="agent-maxConcurrentRuns"
              inputMode="numeric"
              placeholder="Unlimited"
              aria-invalid={fieldState.invalid || undefined}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
              }}
              name={field.name}
              ref={field.ref}
            />
            <p className="text-[11px] text-muted-foreground leading-snug">
              Caps how many runs of this agent run at the same time, including chats. Blank means
              unlimited.
            </p>
            {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
          </Field>
        )}
      />
      <Controller
        control={form.control}
        name="streamIdleTimeoutMs"
        render={({ field, fieldState }) => (
          <Field className="gap-1.5" data-invalid={fieldState.invalid || undefined}>
            <FieldLabel htmlFor="agent-streamIdleTimeoutMs">Stream idle timeout, ms</FieldLabel>
            <Input
              id="agent-streamIdleTimeoutMs"
              inputMode="numeric"
              placeholder="300000"
              aria-invalid={fieldState.invalid || undefined}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
              }}
              name={field.name}
              ref={field.ref}
            />
            <p className="text-[11px] text-muted-foreground leading-snug">
              Abort the provider stream when no data arrives for this long. Blank = 300000 ms (5
              min).
            </p>
            {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
          </Field>
        )}
      />
    </div>
  );
}

function DefaultWorkspaceField({
  form,
  orgId,
  sourceOptions,
}: {
  form: AgentFieldsForm;
  orgId: string;
  sourceOptions: SourceRootOption[];
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInitialPath, setCustomInitialPath] = useState('');
  const [subpathDraft, setSubpathDraft] = useState<string | null>(null);
  const [sourceBrowseOpen, setSourceBrowseOpen] = useState(false);
  const workspaceRef = useWatch({ control: form.control, name: 'defaultWorkspaceRef' }) ?? null;
  const subpathValue = subpathDraft ?? subpathOf(workspaceRef);
  const workspaceDetail = workspaceDetailOf(workspaceRef, sourceOptions);
  const subpathInvalid = subpathValue.trim().startsWith('/');
  const selectedSource =
    workspaceRef && isSubpathRef(workspaceRef)
      ? (sourceOptions.find((item) => item.sourceId === workspaceRef.sourceId) ?? null)
      : null;
  const sourceRoot = selectedSource?.path ?? null;
  const saveWorkspace = (ref: WorkspaceRef) => {
    setSubpathDraft(null);
    form.setValue('defaultWorkspaceRef', ref, { shouldDirty: true });
  };
  const chooseWorkspace = (ref: WorkspaceRef) => {
    setPickerOpen(false);
    saveWorkspace(ref);
  };
  const openCustomPicker = () => {
    setPickerOpen(false);
    setCustomInitialPath(workspaceRef?.kind === 'folder' ? workspaceRef.path : '');
    setCustomOpen(true);
  };
  const commitSubpath = () => {
    if (!workspaceRef || !isSubpathRef(workspaceRef)) {
      return;
    }
    const trimmed = subpathValue.trim();
    if (trimmed === subpathOf(workspaceRef)) {
      setSubpathDraft(null);
      return;
    }
    if (trimmed.startsWith('/')) {
      return;
    }
    saveWorkspace(
      trimmed === '' ? withoutSubpath(workspaceRef) : { ...workspaceRef, subpath: trimmed },
    );
  };
  let triggerLabel = 'Thread directory';
  let triggerIcon: React.ReactNode = (
    <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
  );
  if (workspaceRef?.kind === 'folder') {
    triggerLabel = workspaceRef.path;
  } else if (workspaceRef && isSubpathRef(workspaceRef)) {
    const option = selectedSource;
    triggerLabel = option ? option.name : 'Unavailable';
    triggerIcon = option ? (
      sourceIconOf(option.source)
    ) : (
      <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
    );
  }
  const isThreadMode =
    !workspaceRef || workspaceRef.kind === 'inherit' || workspaceRef.kind === 'thread';
  return (
    <>
      <Field>
        <FieldLabel>Default workspace</FieldLabel>
        <div className="flex items-center gap-1.5">
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger
              className="flex h-7 min-w-0 flex-1 select-none items-center justify-between gap-1.5 whitespace-nowrap rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-left text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
              aria-label="Default workspace"
              data-testid="agent-default-workspace"
            >
              {triggerIcon}
              <span className="min-w-0 flex-1 truncate text-left">{triggerLabel}</span>
              <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="w-[min(24rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-2"
            >
              <div className="flex max-h-80 flex-col overflow-y-auto">
                <WorkspaceOptionRow
                  icon={<FolderIcon className="size-4" />}
                  label="Thread directory"
                  detail="New threads start in a private thread directory"
                  selected={isThreadMode}
                  onClick={() => chooseWorkspace({ kind: 'thread' })}
                />
                {sourceOptions.length > 0 ? (
                  <div className="mt-1 px-2 py-1 font-mono text-[10px] text-muted-foreground uppercase tracking-wide">
                    Sources
                  </div>
                ) : null}
                {sourceOptions.map((option) => (
                  <WorkspaceOptionRow
                    key={option.sourceId}
                    icon={sourceIconOf(option.source)}
                    label={option.name}
                    detail={option.path ?? option.sourceId}
                    selected={selectedSource?.sourceId === option.sourceId}
                    onClick={() => chooseWorkspace({ kind: 'source', sourceId: option.sourceId })}
                  />
                ))}
                {workspaceRef?.kind === 'folder' ? (
                  <WorkspaceOptionRow
                    icon={<FolderIcon className="size-4" />}
                    label={workspaceRef.path.split('/').filter(Boolean).pop() ?? workspaceRef.path}
                    detail={workspaceRef.path}
                    selected
                    onClick={() => setPickerOpen(false)}
                  />
                ) : null}
                <div className="mt-1 border-t pt-1">
                  <WorkspaceOptionRow
                    icon={<FolderSearchIcon className="size-4" />}
                    label="Custom path..."
                    detail="Browse folders on this host"
                    selected={false}
                    onClick={openCustomPicker}
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>
          {workspaceRef && isSubpathRef(workspaceRef) ? (
            <SubfolderInput
              value={subpathValue}
              invalid={subpathInvalid}
              disabled={false}
              ariaLabel="Default workspace subfolder"
              onChange={setSubpathDraft}
              onBlur={commitSubpath}
              onBrowse={() => setSourceBrowseOpen(true)}
              browseDisabled={sourceRoot === null}
            />
          ) : null}
        </div>
        {subpathInvalid ? <FieldError>Subfolder must not start with a slash</FieldError> : null}
        <WorkspaceHint detail={workspaceDetail} />
      </Field>
      {sourceBrowseOpen && selectedSource?.path ? (
        <FolderBrowserDialog
          orgId={orgId}
          nodeLabel={selectedSource.name}
          initialPath={selectedSource.path}
          rootPath={selectedSource.path}
          onResolve={(path) => {
            setSourceBrowseOpen(false);
            if (path === undefined || !workspaceRef || !isSubpathRef(workspaceRef)) {
              return;
            }
            if (path === selectedSource.path) {
              saveWorkspace(withoutSubpath(workspaceRef));
            } else if (path.startsWith(`${selectedSource.path}/`)) {
              saveWorkspace({
                ...workspaceRef,
                subpath: path.slice((selectedSource.path ?? '').length + 1),
              });
            }
          }}
        />
      ) : null}
      {customOpen ? (
        <FolderBrowserDialog
          orgId={orgId}
          nodeLabel="host"
          initialPath={customInitialPath || undefined}
          onResolve={(path) => {
            setCustomOpen(false);
            if (path !== undefined) {
              saveWorkspace({ kind: 'folder', path });
            }
          }}
        />
      ) : null}
    </>
  );
}

function sourceIconOf(source: Source): React.ReactNode {
  if (source.vcs != null) {
    return <FolderGit2Icon className="size-4 text-muted-foreground" />;
  }
  if (source.distribution.kind !== 'host-bound') {
    return <CloudIcon className="size-4 text-muted-foreground" />;
  }
  return <FolderIcon className="size-4 text-muted-foreground" />;
}

function WorkspaceOptionRow({
  icon,
  label,
  detail,
  selected,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
      onClick={onClick}
    >
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{label}</span>
        <span className="truncate font-mono text-muted-foreground text-xs">{detail}</span>
      </span>
      {selected ? <CheckIcon className="ml-auto size-4 shrink-0" /> : null}
    </button>
  );
}

function subpathOf(ref: WorkspaceRef | null): string {
  return ref && isSubpathRef(ref) ? (ref.subpath ?? '') : '';
}

function isSubpathRef(
  ref: WorkspaceRef,
): ref is Extract<WorkspaceRef, { kind: 'source' | 'worktree' }> {
  return ref.kind === 'source' || ref.kind === 'worktree';
}

function WorkspaceHint({ detail }: { detail: string | null }) {
  if (detail) {
    return <p className="font-mono text-[11px] text-muted-foreground leading-snug">{detail}</p>;
  }
  return (
    <p className="text-muted-foreground text-xs leading-snug">
      New threads for this agent start in their private thread directory.
    </p>
  );
}

function workspaceDetailOf(ref: WorkspaceRef | null, roots: SourceRootOption[]): string | null {
  if (!ref || ref.kind === 'inherit' || ref.kind === 'thread') {
    return null;
  }
  if (ref.kind === 'folder') {
    return ref.path;
  }
  const option = roots.find((item) => item.sourceId === ref.sourceId);
  if (!option) {
    return 'Unavailable';
  }
  const base = option.path ?? option.name;
  return ref.subpath !== undefined ? `${base}/${ref.subpath}` : base;
}

function withoutSubpath(ref: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>): WorkspaceRef {
  if (ref.kind === 'worktree') {
    return { kind: 'worktree', sourceId: ref.sourceId, worktreeId: ref.worktreeId };
  }
  return { kind: 'source', sourceId: ref.sourceId };
}
