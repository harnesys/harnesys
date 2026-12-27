import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderSearchIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { type Project, useProjects, useUpdateProject } from '@/entities/project';
import { openDetachSourceDialog } from '@/features/detach-source';
import { openRelocateSourceDialog } from '@/features/relocate-source';
import { getActiveOrgId } from '@/shared/api/active-org';
import { refreshOrgAddonSource } from '@/shared/api/addon-sources';
import { selfNodeCached } from '@/shared/api/fleet';
import { hostsQuery } from '@/shared/api/hosts';
import { projectQueryKey } from '@/shared/api/projects';
import {
  prepareGitSource,
  type Source,
  setDefaultSource,
  setSourceVisibility,
  sourceHostStatusQuery,
  sourceHostStatusQueryKey,
} from '@/shared/api/sources';
import { useOrgId } from '@/shared/config/location';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  SettingsEmpty,
  SettingsField,
  SettingsSave,
  SettingsSection,
} from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import {
  detachTargetFor,
  distributionLabelFor,
  projectHostName,
  relocateTargetFor,
} from '../model/project-targets';
import { SourceHostCapabilityNotice } from './source-capability-notice';
import { SourceHostStatusMatrix } from './source-host-status-matrix';
import { LifecycleSection } from './source-lifecycle-section';
import { SourceLspSection } from './source-lsp-section';
import { SourceWorktreesPanel } from './source-worktrees-panel';

export function GeneralPane({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const projectQuery = useProjects();
  const project = (projectQuery.data ?? []).find((item) => item.id === projectId) ?? null;
  const orgId = useOrgId() ?? getActiveOrgId() ?? '';
  if (!project) {
    return (
      <SettingsEmpty
        title="Source is not available on this surface"
        description="It may live on another machine in this organization."
        testId="source-general-missing"
      />
    );
  }
  return (
    <div className="flex w-full flex-col gap-6" data-testid="source-general-pane">
      <GeneralSection
        key={`${project.id}:${project.name}:${project.uiVisibility ?? 'org'}`}
        project={project}
        orgId={orgId}
        onClose={onClose}
      />
      <SourceHostCapabilityNotice
        connectionId={project.connectionId}
        capabilities={project.capabilities}
      />
      {orgId ? (
        <SourceHostStatusMatrix
          orgId={orgId}
          sourceId={project.id}
          hasRemote={project.gitRemote != null}
          originHostId={project.hostId ?? null}
        />
      ) : null}
      {orgId && project.hasGit && project.capabilities.git ? (
        <SourceWorktreesPanel orgId={orgId} sourceId={project.id} />
      ) : null}
      {project.capabilities.lsp ? <SourceLspSection projectId={project.id} /> : null}
      <LifecycleSection project={project} orgId={orgId} onClose={onClose} />
    </div>
  );
}

function GeneralSection({
  project,
  orgId,
  onClose,
}: {
  project: Project;
  orgId: string;
  onClose: () => void;
}) {
  const selfNodeId = selfNodeCached();
  const [name, setName] = useState(project.name);
  const [visibility, setVisibility] = useState<'org' | 'host'>(project.uiVisibility ?? 'org');
  const update = useUpdateProject();
  const queryClient = useQueryClient();
  const { data: hosts = [] } = useQuery({ ...hostsQuery(orgId), enabled: Boolean(orgId) });
  const statusQuery = useQuery({
    ...sourceHostStatusQuery(orgId, project.id),
    enabled: Boolean(orgId),
  });
  const surfaceHostId = selfNodeId ?? project.hostId ?? '';
  const surfaceStatus =
    statusQuery.data?.statuses.find((row) => row.hostId === surfaceHostId) ??
    statusQuery.data?.statuses.find((row) => row.materialization === 'ready') ??
    statusQuery.data?.statuses[0];
  const folderPath = project.path ?? surfaceStatus?.path ?? null;
  const folderMissing = folderPath === null || surfaceStatus?.errorCode === 'SOURCE_PATH_MISSING';
  const visibilityMutation = useMutation({
    mutationFn: (next: 'org' | 'host') => {
      if (!orgId) {
        return Promise.reject(new Error('No active org'));
      }
      return setSourceVisibility(orgId, project.id, next);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectQueryKey });
      toast.add({ title: 'Visibility updated' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not update visibility',
      });
    },
  });
  const defaultMutation = useMutation({
    mutationFn: (): Promise<Source> => {
      if (!orgId) {
        return Promise.reject(new Error('No active org'));
      }
      return setDefaultSource(orgId, project.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectQueryKey });
      toast.add({ title: 'Default source updated' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not set the default source',
      });
    },
  });
  const retry = useMutation({
    mutationFn: async (): Promise<void> => {
      if (!orgId) {
        throw new Error('No active org');
      }
      if (project.driver === 'addon-cloud' && project.addonId) {
        await refreshOrgAddonSource(orgId, project.addonId, project.id);
        return;
      }
      await prepareGitSource(orgId, project.id, surfaceHostId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: sourceHostStatusQueryKey(orgId, project.id),
      });
      await queryClient.invalidateQueries({ queryKey: projectQueryKey });
      toast.add({ title: 'Retry started' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not retry source',
      });
    },
  });
  const nameDirty = name.trim() !== project.name;
  const nameInvalid = name.trim().length === 0;
  const saveName = () => {
    void update
      .mutateAsync({
        id: project.id,
        name: name.trim(),
      })
      .then((next) => {
        setName(next.name);
        toast.add({ title: 'Source renamed' });
      })
      .catch((error: unknown) => {
        toast.add({
          title: error instanceof Error ? error.message : 'Could not rename source',
        });
      });
  };
  const distributionLabel = distributionLabelFor(project);
  const hostName = projectHostName(project, hosts, selfNodeId);
  const relocateTarget = relocateTargetFor(project);
  const detachTarget = detachTargetFor(project);
  return (
    <SettingsSection
      label="Source"
      description="Renaming changes the display label only. The folder path does not move."
      actions={
        <SettingsSave
          dirty={nameDirty}
          pending={update.isPending}
          invalid={nameInvalid}
          onSave={saveName}
          onDiscard={() => setName(project.name)}
          testId="source-general-save"
        />
      }
      testId="source-general"
    >
      <SettingsField label="Name" htmlFor="source-settings-name">
        <Input
          id="source-settings-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={nameInvalid || undefined}
        />
      </SettingsField>
      <SettingsField
        label="Folder path"
        description={
          folderMissing
            ? undefined
            : 'Stored on the host. The path is the filesystem identity for agents and files.'
        }
        error={folderMissing ? `Folder not found: ${folderPath ?? 'Unavailable'}` : null}
        htmlFor="source-settings-folder"
      >
        <div className="flex w-full flex-col gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Input
              id="source-settings-folder"
              className="min-w-0 flex-1 font-mono"
              value={folderPath ?? 'Unavailable'}
              readOnly
            />
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              title="Choose a new folder"
              aria-label="Relocate source to another folder"
              onClick={() => {
                void openRelocateSourceDialog(relocateTarget, orgId);
              }}
            >
              <FolderSearchIcon className="size-3.5" />
            </Button>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {folderMissing && (project.hasGit || project.addonId) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={retry.isPending || !surfaceHostId}
                onClick={() => retry.mutate()}
              >
                Retry
              </Button>
            ) : null}
            {project.isDefault === true ? null : (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  void openDetachSourceDialog(detachTarget, orgId).then((detached) => {
                    if (detached) {
                      onClose();
                    }
                  });
                }}
              >
                <Trash2Icon />
                Detach
              </Button>
            )}
          </div>
        </div>
      </SettingsField>
      <SettingsField
        label="Default source"
        htmlFor="source-settings-default"
        description="Runs and issues that do not specify a source use the default. Every organization has one."
      >
        <div className="flex items-center gap-2">
          <Switch
            id="source-settings-default"
            checked={project.isDefault === true}
            disabled={project.isDefault === true || defaultMutation.isPending}
            onCheckedChange={(checked) => {
              if (checked) {
                defaultMutation.mutate();
              }
            }}
            aria-label="Make this the default source"
            data-testid="source-settings-default"
          />
          <span className="text-muted-foreground text-xs">
            {project.isDefault === true ? 'This is the default source' : 'Make this the default'}
          </span>
        </div>
      </SettingsField>
      <SettingsField label="Distribution" htmlFor="source-settings-driver">
        <Input id="source-settings-driver" value={distributionLabel} readOnly />
      </SettingsField>
      <SettingsField label="Host" htmlFor="source-settings-host">
        <Input id="source-settings-host" value={hostName} readOnly />
      </SettingsField>
      <SettingsField
        label="Visibility"
        htmlFor="source-settings-visibility"
        description={
          project.driver === 'host-bound'
            ? 'Host-only hides this source from other machines in the org.'
            : 'SSH and add-on sources are always visible to the organization.'
        }
      >
        <Select
          items={
            project.driver === 'host-bound'
              ? [
                  { value: 'org', label: 'Entire org' },
                  { value: 'host', label: 'This host only' },
                ]
              : [{ value: 'org', label: 'Entire org' }]
          }
          value={project.driver === 'host-bound' ? visibility : 'org'}
          disabled={project.driver !== 'host-bound' || visibilityMutation.isPending}
          onValueChange={(next) => {
            if (next !== 'org' && next !== 'host') {
              return;
            }
            setVisibility(next);
            visibilityMutation.mutate(next);
          }}
        >
          <SelectTrigger id="source-settings-visibility" size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="w-full" align="start">
            <SelectItem value="org">Entire org</SelectItem>
            <SelectItem value="host">This host only</SelectItem>
          </SelectContent>
        </Select>
      </SettingsField>
    </SettingsSection>
  );
}
