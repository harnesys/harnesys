import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { fleetNodesQuery, hostsQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { projectQueryKey } from '@/shared/api/projects';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { AddonSourcePicker } from '@/widgets/addon-source-picker';
import { FolderBrowser } from '@/widgets/folder-browser';
import {
  type AddSourceFieldsInput,
  type AddSourceFieldsOutput,
  type AddSourceSeed,
  type AddSourceTab,
  addSourceFieldsSchema,
  emptyAddSourceFields,
} from '../model/add-source-fields';
import { createSourceFromFields } from '../model/attach-source-mutation';
import {
  buildHostOptions,
  routeForValue,
  selectionFor,
  targetValueFor,
  withRoute,
} from '../model/source-targets';
import { resolveTabs, useAddonSourceTabs } from '../model/use-addon-source-tabs';

const visibilityItems = [
  { value: 'org', label: 'Org' },
  { value: 'host', label: 'Host' },
];

export function AddSourceDialog({ onResolve, data }: DialogComponentProps<boolean, AddSourceSeed>) {
  const queryClient = useQueryClient();
  const orgId = getActiveOrgId();
  const seed = data ?? {};
  const { data: nodes } = useQuery(fleetNodesQuery);
  const { data: hosts } = useQuery({ ...hostsQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const hostItems = buildHostOptions(nodes ?? [], hosts ?? []);
  const showHostSelect = hostItems.length > 1;
  const form = useForm<AddSourceFieldsInput, unknown, AddSourceFieldsOutput>({
    resolver: zodResolver(addSourceFieldsSchema),
    defaultValues: emptyAddSourceFields(seed),
  });
  const [activeTab, setActiveTab] = useState<string>(
    seed.connectionId ? 'folder' : (seed.tab ?? 'folder'),
  );
  const hostId = form.watch('hostId') ?? '';
  const connectionId = form.watch('connectionId') ?? '';
  const targetValue = targetValueFor(hostId, connectionId, hostItems);
  const route = routeForValue(targetValue, hostId, connectionId, hostItems);
  const sshSelected = Boolean(route.connectionId);
  const selectedSummary = (hosts ?? []).find(
    (host) => host.kind === 'ssh' && host.connection?.id === route.connectionId,
  )?.connection?.summary;
  const selectTarget = (next: string | null) => {
    if (next === null) {
      return;
    }
    const selection = selectionFor(next, hostItems);
    form.setValue('hostId', selection.hostId);
    form.setValue('connectionId', selection.connectionId);
    if (selection.connectionId && activeTab !== 'folder') {
      setActiveTab('folder');
      form.setValue('tab', 'folder');
    }
    const nextRoute = routeForValue(next, selection.hostId, selection.connectionId, hostItems);
    if (nextRoute.hostId !== route.hostId || nextRoute.connectionId !== route.connectionId) {
      form.setValue('absolutePath', '');
    }
  };
  const mutation = useMutation({
    mutationFn: (values: AddSourceFieldsOutput) =>
      createSourceFromFields(orgId, withRoute(values, route)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectQueryKey });
      toast.add({ title: 'Source added' });
      onResolve?.(true);
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Attach failed';
      toast.add({ title: 'Attach failed', description: msg });
    },
  });
  const sourceTabs = useAddonSourceTabs(orgId);
  const { tabsValue, selectedSourceTab, isGit } = resolveTabs(activeTab, sshSelected, sourceTabs);
  const handlePickerAttached = async () => {
    await queryClient.invalidateQueries({ queryKey: projectQueryKey });
    toast.add({ title: 'Source added' });
    onResolve?.(true);
  };
  const cancelButton = (
    <Button type="button" variant="outline" onClick={() => onResolve?.()}>
      Cancel
    </Button>
  );
  return (
    <Tabs
      className="gap-4"
      value={tabsValue}
      onValueChange={(value) => {
        setActiveTab(value);
        if (value === 'folder' || value === 'git') {
          form.setValue('tab', value satisfies AddSourceTab);
        }
      }}
    >
      <TabsList className="w-full">
        <TabsTrigger value="folder" className="flex-1">
          Folder
        </TabsTrigger>
        {sshSelected ? null : (
          <TabsTrigger value="git" className="flex-1">
            Remote Git
          </TabsTrigger>
        )}
        {sourceTabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="flex-1">
            {tab.kind.title}
          </TabsTrigger>
        ))}
      </TabsList>
      {selectedSourceTab ? (
        <>
          <TabsContent value={selectedSourceTab.value}>
            <AddonSourcePicker
              orgId={orgId ?? ''}
              addonId={selectedSourceTab.addonId}
              kind={selectedSourceTab.kind}
              onChanged={handlePickerAttached}
            />
          </TabsContent>
          <DialogFooter>{cancelButton}</DialogFooter>
        </>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit((values) => {
            mutation.mutate(values);
          })}
        >
          <TabsContent value="folder">
            <FieldGroup>
              <Controller
                control={form.control}
                name="absolutePath"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="add-source-folder-path">Folder path</FieldLabel>
                    <FolderBrowser
                      key={`${route.hostId}:${route.connectionId}`}
                      orgId={orgId ?? undefined}
                      hostId={route.hostId || undefined}
                      connectionId={route.connectionId || undefined}
                      autoFocus
                      inputId="add-source-folder-path"
                      invalid={fieldState.invalid || undefined}
                      onChange={field.onChange}
                    />
                    <FieldDescription>
                      Browse the selected host and pick a folder, or type a path and press Apply.
                    </FieldDescription>
                    {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                  </Field>
                )}
              />
            </FieldGroup>
          </TabsContent>
          {sshSelected ? null : (
            <TabsContent value="git">
              <FieldGroup>
                <Controller
                  control={form.control}
                  name="url"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid || undefined}>
                      <FieldLabel htmlFor="add-source-git-url">Repository URL</FieldLabel>
                      <Input
                        {...field}
                        id="add-source-git-url"
                        placeholder="https://github.com/org/repo.git"
                        autoFocus={isGit}
                        aria-invalid={fieldState.invalid || undefined}
                      />
                      <FieldDescription>Public HTTPS URL (no token in config).</FieldDescription>
                      {fieldState.error ? (
                        <FieldError>{fieldState.error.message}</FieldError>
                      ) : null}
                    </Field>
                  )}
                />
                <Controller
                  control={form.control}
                  name="branch"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="add-source-git-branch">Branch</FieldLabel>
                      <Input
                        {...field}
                        id="add-source-git-branch"
                        placeholder="Default branch if empty"
                      />
                      <FieldDescription>
                        Leave empty to use the remote default branch.
                      </FieldDescription>
                    </Field>
                  )}
                />
                <Controller
                  control={form.control}
                  name="credRef"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="add-source-git-cred">Credential reference</FieldLabel>
                      <Input
                        {...field}
                        id="add-source-git-cred"
                        placeholder="Optional credential reference"
                      />
                      <FieldDescription>
                        Reference to a stored credential for private repositories.
                      </FieldDescription>
                    </Field>
                  )}
                />
              </FieldGroup>
            </TabsContent>
          )}
          <FieldGroup>
            <Controller
              control={form.control}
              name="name"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="add-source-name">Name</FieldLabel>
                  <Input {...field} id="add-source-name" placeholder="Optional display name" />
                  <FieldDescription>Defaults to the folder or repository name.</FieldDescription>
                </Field>
              )}
            />
            {showHostSelect ? (
              <Field>
                <FieldLabel htmlFor="add-source-host">Host</FieldLabel>
                <Select items={hostItems} value={targetValue} onValueChange={selectTarget}>
                  <SelectTrigger id="add-source-host" size="sm" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="w-full" align="start">
                    {hostItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  {selectedSummary
                    ? `Browse ${selectedSummary.username}@${selectedSummary.host}:${selectedSummary.port} over SFTP. Remote Git requires a fleet node.`
                    : 'Host that owns the folder or materializes the clone.'}
                </FieldDescription>
              </Field>
            ) : null}
            <Controller
              control={form.control}
              name="uiVisibility"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="add-source-visibility">Visibility</FieldLabel>
                  <Select
                    items={visibilityItems}
                    value={field.value}
                    onValueChange={(next) => {
                      if (next === 'org' || next === 'host') {
                        field.onChange(next);
                      }
                    }}
                  >
                    <SelectTrigger id="add-source-visibility" size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="w-full" align="start">
                      {visibilityItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    Org shows the source to everyone; Host keeps it visible on the selected host
                    only.
                  </FieldDescription>
                </Field>
              )}
            />
          </FieldGroup>
          <DialogFooter>
            {cancelButton}
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Adding...' : 'Add source'}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Tabs>
  );
}
