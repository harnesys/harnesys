import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { type Project, useProjects, useUpdateProject } from '@/entities/project';
import { openDetachSourceDialog } from '@/features/detach-source';
import { openRelocateSourceDialog } from '@/features/relocate-source';
import { getActiveOrgId } from '@/shared/api/active-org';
import { refreshOrgAddonSource } from '@/shared/api/addon-sources';
import { revealProjectEntry } from '@/shared/api/files';
import { selfNodeCached } from '@/shared/api/fleet';
import { hostsQuery } from '@/shared/api/hosts';
import { projectQueryKey } from '@/shared/api/projects';
import {
  prepareGitSource,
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
  const folderMissing = project.path === null || surfaceStatus?.errorCode === 'SOURCE_PATH_MISSING';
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
        error={folderMissing ? `Folder not found: ${project.path ?? 'Unavailable'}` : null}
        htmlFor="source-settings-folder"
      >
        <div className="flex w-full flex-col gap-2">
          <Input
            id="source-settings-folder"
            value={project.path ?? 'Unavailable'}
            readOnly
            className="font-mono"
          />
          <div className="flex flex-wrap justify-end gap-2">
            {project.pathKind === 'local' && project.path ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void revealProjectEntry(project.id, '.').catch((error: unknown) => {
                    toast.add({
                      title: error instanceof Error ? error.message : 'Could not open folder',
                    });
                  });
                }}
              >
                Open folder
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void openRelocateSourceDialog(relocateTarget, orgId);
              }}
            >
              Relocate
            </Button>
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
            {project.managed === true ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  void openDetachSourceDialog(detachTarget, orgId).then((detached) => {
                    if (detached) {
                      onClose();
                    }
                  });
                }}
              >
                Detach
              </Button>
            )}
          </div>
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
        description="Host-only hides this source from other machines in the org."
      >
        <Select
          items={[
            { value: 'org', label: 'Entire org' },
            { value: 'host', label: 'This host only' },
          ]}
          value={visibility}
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
