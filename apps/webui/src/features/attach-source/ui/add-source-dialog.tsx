import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { type UseFormReturn, useForm } from 'react-hook-form';
import { openDetachSourceDialog } from '@/features/detach-source';
import { fleetNodesQuery, hostsQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { selfNodeCached } from '@/shared/api/fleet';
import { type BridgedProject, projectQuery } from '@/shared/api/projects';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import {
  type AddSourceFieldsInput,
  type AddSourceFieldsOutput,
  type AddSourceSeed,
  type AddSourceTab,
  addSourceFieldsSchema,
  emptyAddSourceFields,
  tabLabel,
} from '../model/add-source-fields';
import { folderNameFromPath } from '../model/folder-name';
import {
  buildHostOptions,
  type HostOption,
  hostOptionsForMode,
  selectionFor,
  targetValueFor,
} from '../model/source-targets';
import { type FailedAttach, useAddSourceMutation } from '../model/use-add-source-mutation';
import { useAddonSourceKinds } from '../model/use-addon-source-tabs';
import { AddonSourceSelect, type AddonSourceSelection } from './addon-source-select';
import { GitSourceFields } from './git-source-fields';
import { SourceDestinationField } from './source-destination-field';

type AddSourceForm = UseFormReturn<AddSourceFieldsInput, unknown, AddSourceFieldsOutput>;

function hostModeForTab(tab: AddSourceTab): 'folder' | 'clone' | 'local' {
  if (tab === 'folder') {
    return 'folder';
  }
  if (tab === 'addon-cloud') {
    return 'local';
  }
  return 'clone';
}

function selectHost(form: AddSourceForm, next: string, options: readonly HostOption[]): void {
  const selection = selectionFor(next, options);
  form.setValue('hostId', selection.hostId);
  form.setValue('connectionId', selection.connectionId);
  form.setValue('destinationPath', '');
  if (selection.connectionId) {
    form.setValue('tab', 'folder');
  }
}

function clearAddonFields(form: AddSourceForm): void {
  form.setValue('addonId', '');
  form.setValue('sourceKindId', '');
  form.setValue('folderId', '');
}

function applyTabSelection(
  form: AddSourceForm,
  next: string,
  sshSelected: boolean,
  options: readonly HostOption[],
): AddSourceTab | null {
  const value = next as AddSourceTab;
  if (sshSelected && value !== 'folder') {
    return null;
  }
  form.setValue('tab', value);
  if (value === 'addon-cloud') {
    const local = hostOptionsForMode(options, 'local')[0];
    if (local) {
      form.setValue('hostId', local.hostId ?? '');
      form.setValue('connectionId', '');
      form.setValue('destinationPath', '');
    }
  }
  if (value !== 'addon-cloud' && value !== 'addon-git') {
    clearAddonFields(form);
  }
  return value;
}

function setDefaultName(form: AddSourceForm, next: string): void {
  if (!(form.getValues('name') ?? '').trim()) {
    form.setValue('name', next);
  }
}

function selectAddon(form: AddSourceForm, selection: AddonSourceSelection | null): void {
  if (!selection) {
    form.setValue('folderId', '');
    return;
  }
  form.setValue('addonId', selection.addonId);
  form.setValue('sourceKindId', selection.sourceKindId);
  form.setValue('folderId', selection.folderId);
  form.setValue('accountId', selection.accountId ?? '');
  setDefaultName(form, selection.name);
}

function changeDestination(form: AddSourceForm, next: string, tab: AddSourceTab): void {
  form.setValue('destinationPath', next);
  if (tab === 'folder' && !(form.getValues('name') ?? '').trim()) {
    form.setValue('name', folderNameFromPath(next));
  }
}

function failedProject(
  projects: readonly BridgedProject[],
  failed: FailedAttach | null,
): BridgedProject | null {
  if (failed === null) {
    return null;
  }
  return (
    projects.find((project) => project.path !== null && project.path === failed.path.trim()) ?? null
  );
}

async function detachFailedSource(source: BridgedProject, orgId: string): Promise<boolean | null> {
  return await openDetachSourceDialog(
    {
      id: source.id,
      name: source.name,
      managed: source.managed === true,
      path: source.path,
      pathKind: source.pathKind,
      distributionKind: source.driver ?? 'host-bound',
      ...(source.addonId ? { addonId: source.addonId } : {}),
    },
    orgId,
  );
}

function runDetach(source: BridgedProject | null, orgId: string | null, onDone: () => void): void {
  if (!source || !orgId) {
    return;
  }
  void detachFailedSource(source, orgId).then((detached) => {
    if (detached) {
      onDone();
    }
  });
}

export function AddSourceDialog({ onResolve, data }: DialogComponentProps<boolean, AddSourceSeed>) {
  const orgId = getActiveOrgId();
  const seed = data ?? {};
  const { data: nodes } = useQuery(fleetNodesQuery);
  const { data: hosts } = useQuery({ ...hostsQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const selfNodeId = selfNodeCached();
  const allHostOptions = buildHostOptions(nodes ?? [], hosts ?? [], selfNodeId);
  const projects = useQuery(projectQuery).data ?? [];
  const kinds = useAddonSourceKinds(orgId ?? '');
  const form = useForm<AddSourceFieldsInput, unknown, AddSourceFieldsOutput>({
    resolver: zodResolver(addSourceFieldsSchema),
    defaultValues: emptyAddSourceFields(seed),
  });
  const [failed, setFailed] = useState<FailedAttach | null>(null);
  const [addonValue, setAddonValue] = useState('');
  const tab = form.watch('tab');
  const hostId = form.watch('hostId') ?? '';
  const connectionId = form.watch('connectionId') ?? '';
  const destinationPath = form.watch('destinationPath') ?? '';
  const name = form.watch('name') ?? '';
  const hostValue = targetValueFor(hostId, connectionId, allHostOptions);
  const route = selectionFor(hostValue, allHostOptions);
  const sshSelected = Boolean(route.connectionId);
  const hostOptions = hostOptionsForMode(allHostOptions, hostModeForTab(tab));
  const mutation = useAddSourceMutation(orgId, {
    onFailed: setFailed,
    onReset: () => {
      setFailed(null);
    },
    onResolved: (added) => {
      onResolve?.(added);
    },
  });
  const failedSource = failedProject(projects, failed);
  const changeHost = (next: string) => {
    selectHost(form, next, allHostOptions);
  };
  const changeTab = (next: string) => {
    const value = applyTabSelection(form, next, sshSelected, allHostOptions);
    if (value === null) {
      return;
    }
    setFailed(null);
    if (value !== 'addon-cloud' && value !== 'addon-git') {
      setAddonValue('');
    }
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={form.handleSubmit((values) => {
        mutation.mutate(values);
      })}
    >
      <Tabs className="gap-4" value={tab} onValueChange={changeTab}>
        <SourceTabTriggers
          sshSelected={sshSelected}
          cloudCount={kinds.cloud.length}
          gitCount={kinds.git.length}
        />
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="add-source-name">Name</FieldLabel>
            <Input
              id="add-source-name"
              value={name}
              placeholder="Optional display name"
              onChange={(event) => {
                form.setValue('name', event.target.value);
              }}
            />
            <FieldDescription>Defaults to the folder or repository name.</FieldDescription>
          </Field>
          <SourceDestinationField
            orgId={orgId ?? ''}
            idPrefix="add-source"
            hostOptions={hostOptions}
            hostValue={hostValue}
            onHostChange={changeHost}
            hostId={route.hostId}
            connectionId={route.connectionId}
            defaultHostId={route.hostId || selfNodeId || undefined}
            defaultName={name}
            destination={destinationPath}
            onDestinationChange={(next) => {
              changeDestination(form, next, tab);
            }}
            required={tab === 'folder'}
            label={tab === 'folder' ? 'Folder path' : 'Destination folder (optional)'}
            invalid={form.formState.errors.destinationPath !== undefined}
            error={form.formState.errors.destinationPath?.message ?? null}
          />
          <VisibilityField form={form} />
        </FieldGroup>
        <TabsContent value="folder">
          <p className="text-muted-foreground text-xs">
            The selected folder becomes the source. Its absolute path is shown above.
          </p>
        </TabsContent>
        {sshSelected ? null : <GitTabContent form={form} />}
        <TabsContent value="addon-cloud">
          <AddonSourceSelect
            orgId={orgId ?? ''}
            options={kinds.cloud}
            selectedValue={addonValue}
            onSelectKind={setAddonValue}
            accountId={form.watch('accountId') || undefined}
            onAccountChange={(next) => form.setValue('accountId', next ?? '')}
            onSelection={(selection) => {
              selectAddon(form, selection);
            }}
            onDefaultName={(next) => {
              setDefaultName(form, next);
            }}
          />
        </TabsContent>
        <TabsContent value="addon-git">
          <AddonSourceSelect
            orgId={orgId ?? ''}
            options={kinds.git}
            selectedValue={addonValue}
            onSelectKind={setAddonValue}
            accountId={form.watch('accountId') || undefined}
            onAccountChange={(next) => form.setValue('accountId', next ?? '')}
            onSelection={(selection) => {
              selectAddon(form, selection);
            }}
            onDefaultName={(next) => {
              setDefaultName(form, next);
            }}
          />
        </TabsContent>
        {failed ? (
          <FailedSourcePanel
            failure={failed}
            sourceId={failedSource?.id ?? null}
            pending={mutation.isPending}
            onRetry={() => mutation.mutate(failed.values)}
            onDetach={() => {
              runDetach(failedSource, orgId, () => setFailed(null));
            }}
          />
        ) : null}
      </Tabs>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Adding...' : 'Add source'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function FailedSourcePanel({
  failure,
  sourceId,
  pending,
  onRetry,
  onDetach,
}: {
  failure: FailedAttach;
  sourceId: string | null;
  pending: boolean;
  onRetry: () => void;
  onDetach: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-3">
      <SettingsErrorBanner message={`Source failed: ${failure.message}`} />
      <p className="text-muted-foreground text-xs">
        Path: <span className="font-mono">{failure.path || 'Unavailable'}</span>
      </p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onRetry}>
          Retry
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={!sourceId} onClick={onDetach}>
          Detach
        </Button>
      </div>
      {sourceId ? null : (
        <p className="text-muted-foreground text-xs">
          Detach becomes available once the failed source appears in the source list.
        </p>
      )}
    </div>
  );
}

function VisibilityField({ form }: { form: AddSourceForm }) {
  return (
    <Field>
      <FieldLabel htmlFor="add-source-visibility">Visibility</FieldLabel>
      <Select
        items={[
          { value: 'org', label: 'Entire org' },
          { value: 'host', label: 'This host only' },
        ]}
        value={form.watch('uiVisibility')}
        onValueChange={(next) => {
          if (next === 'org' || next === 'host') {
            form.setValue('uiVisibility', next);
          }
        }}
      >
        <SelectTrigger id="add-source-visibility" size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="w-full" align="start">
          <SelectItem value="org">Entire org</SelectItem>
          <SelectItem value="host">This host only</SelectItem>
        </SelectContent>
      </Select>
      <FieldDescription>
        Host-only hides this source from other machines in the org.
      </FieldDescription>
    </Field>
  );
}

function SourceTabTriggers({
  sshSelected,
  cloudCount,
  gitCount,
}: {
  sshSelected: boolean;
  cloudCount: number;
  gitCount: number;
}) {
  return (
    <TabsList className="w-full">
      <TabsTrigger value="folder" className="flex-1">
        {tabLabel('folder')}
      </TabsTrigger>
      {sshSelected ? null : (
        <TabsTrigger value="git" className="flex-1">
          {tabLabel('git')}
        </TabsTrigger>
      )}
      {sshSelected || cloudCount === 0 ? null : (
        <TabsTrigger value="addon-cloud" className="flex-1">
          {tabLabel('addon-cloud')}
        </TabsTrigger>
      )}
      {sshSelected || gitCount === 0 ? null : (
        <TabsTrigger value="addon-git" className="flex-1">
          {tabLabel('addon-git')}
        </TabsTrigger>
      )}
    </TabsList>
  );
}

function GitTabContent({ form }: { form: AddSourceForm }) {
  return (
    <TabsContent value="git">
      <GitSourceFields
        form={form}
        onDefaultName={(next) => {
          setDefaultName(form, next);
        }}
      />
    </TabsContent>
  );
}
