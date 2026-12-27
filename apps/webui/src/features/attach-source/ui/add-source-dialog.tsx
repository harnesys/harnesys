import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { fleetNodesQuery, hostsQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { contentGuardStatusQueryKey, trustGuardPath } from '@/shared/api/content-guard';
import { selfNodeCached } from '@/shared/api/fleet';
import { projectQuery } from '@/shared/api/projects';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Tabs, TabsContent } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import {
  type AddSourceFieldsInput,
  type AddSourceFieldsOutput,
  type AddSourceSeed,
  type AddSourceTab,
  addSourceFieldsSchema,
  emptyAddSourceFields,
} from '../model/add-source-fields';
import { failedProject, runDetach } from '../model/failed-attach';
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
import { SourceTabTriggers } from './add-source-tab-triggers';
import { AddonSourceSelect, type AddonSourceSelection } from './addon-source-select';
import { SourceDestinationField } from './source-destination-field';
import {
  type AddSourceForm,
  FailedSourcePanel,
  GitTabContent,
  TrustGuardField,
  VisibilityField,
} from './source-form-sections';

function hostModeForTab(tab: AddSourceTab): 'folder' | 'clone' | 'local' {
  if (tab === 'folder') {
    return 'folder';
  }
  if (tab === 'addon-cloud') {
    return 'local';
  }
  return 'clone';
}

function visibilityRestriction(tab: AddSourceTab, sshSelected: boolean): string | null {
  if (tab === 'addon-cloud' || tab === 'addon-git') {
    return 'Add-on sources are always visible to the organization.';
  }
  if (sshSelected) {
    return 'SSH sources are always visible to the organization.';
  }
  return null;
}

function selectHost(form: AddSourceForm, next: string, options: readonly HostOption[]): void {
  const selection = selectionFor(next, options);
  form.setValue('hostId', selection.hostId);
  form.setValue('connectionId', selection.connectionId);
  form.setValue('destinationPath', '');
  if (selection.connectionId) {
    form.setValue('tab', 'folder');
    form.setValue('uiVisibility', 'org');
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
  if (value === 'addon-cloud' || value === 'addon-git') {
    form.setValue('uiVisibility', 'org');
  }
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

function setDefaultName(form: AddSourceForm, next: string, nameTouched: boolean): void {
  if (!nameTouched) {
    form.setValue('name', next);
  }
}

function selectAddon(
  form: AddSourceForm,
  selection: AddonSourceSelection | null,
  nameTouched: boolean,
): void {
  if (!selection) {
    form.setValue('folderId', '');
    return;
  }
  form.setValue('addonId', selection.addonId);
  form.setValue('sourceKindId', selection.sourceKindId);
  form.setValue('folderId', selection.folderId);
  form.setValue('accountId', selection.accountId ?? '');
  setDefaultName(form, selection.name, nameTouched);
}

function changeDestination(
  form: AddSourceForm,
  next: string,
  tab: AddSourceTab,
  nameTouched: boolean,
): void {
  form.setValue('destinationPath', next);
  if (tab === 'folder' && !nameTouched) {
    form.setValue('name', folderNameFromPath(next));
  }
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
  const queryClient = useQueryClient();
  const nameTouchedRef = useRef(false);
  const [failed, setFailed] = useState<FailedAttach | null>(null);
  const [trustGuard, setTrustGuard] = useState(true);
  const [addonValue, setAddonValue] = useState('');
  const tab = form.watch('tab');
  const hostId = form.watch('hostId') ?? '';
  const connectionId = form.watch('connectionId') ?? '';
  const destinationPath = form.watch('destinationPath') ?? '';
  const name = form.watch('name') ?? '';
  const hostValue = targetValueFor(hostId, connectionId, allHostOptions);
  const route = selectionFor(hostValue, allHostOptions);
  const sshSelected = Boolean(route.connectionId);
  const visibilityRestrictedToOrg = visibilityRestriction(tab, sshSelected);
  const hostOptions = hostOptionsForMode(allHostOptions, hostModeForTab(tab));
  const mutation = useAddSourceMutation(orgId, {
    onFailed: setFailed,
    onReset: () => {
      setFailed(null);
    },
    onAdded: async (source) => {
      if (!(trustGuard && orgId && source.path)) {
        return;
      }
      try {
        await trustGuardPath(orgId, source.path);
        await queryClient.invalidateQueries({ queryKey: contentGuardStatusQueryKey(orgId) });
      } catch (error) {
        toast.add({
          type: 'error',
          title: 'Source added, but content guard trust failed',
          description:
            error instanceof Error
              ? error.message
              : 'Try adding the path on the Content guard page.',
        });
      }
    },
    onResolved: (added) => {
      onResolve?.(added);
    },
  });
  const failedSource = failedProject(projects, failed);
  const changeHost = (next: string) => {
    selectHost(form, next, allHostOptions);
    if (!nameTouchedRef.current) {
      form.setValue('name', '');
    }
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
      className="flex min-h-0 flex-1 flex-col gap-4"
      onSubmit={form.handleSubmit((values) => {
        mutation.mutate(values);
      })}
    >
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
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
                  nameTouchedRef.current = true;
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
                changeDestination(form, next, tab, nameTouchedRef.current);
              }}
              required={tab === 'folder'}
              label={tab === 'folder' ? 'Folder path' : 'Destination folder (optional)'}
              invalid={form.formState.errors.destinationPath !== undefined}
              error={form.formState.errors.destinationPath?.message ?? null}
            />
            <VisibilityField form={form} restrictedToOrg={visibilityRestrictedToOrg} />
            <TrustGuardField checked={trustGuard} onChange={setTrustGuard} />
          </FieldGroup>
          <TabsContent value="folder">
            <p className="text-muted-foreground text-xs">
              The selected folder becomes the source. Its absolute path is shown above.
            </p>
          </TabsContent>
          {sshSelected ? null : (
            <GitTabContent
              form={form}
              onDefaultName={(next) => setDefaultName(form, next, nameTouchedRef.current)}
            />
          )}
          <TabsContent value="addon-cloud">
            <AddonSourceSelect
              orgId={orgId ?? ''}
              options={kinds.cloud}
              selectedValue={addonValue}
              onSelectKind={setAddonValue}
              accountId={form.watch('accountId') || undefined}
              onAccountChange={(next) => form.setValue('accountId', next ?? '')}
              onSelection={(selection) => {
                selectAddon(form, selection, nameTouchedRef.current);
              }}
              onDefaultName={(next) => {
                setDefaultName(form, next, nameTouchedRef.current);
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
                selectAddon(form, selection, nameTouchedRef.current);
              }}
              onDefaultName={(next) => {
                setDefaultName(form, next, nameTouchedRef.current);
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
      </div>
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
