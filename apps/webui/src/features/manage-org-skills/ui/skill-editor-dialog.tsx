import type { CreateOrgSkillBody, SkillFileContent, UpdateOrgSkillBody } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  createOrgSkill,
  createPersonalSkill,
  getOrgSkill,
  getPersonalSkill,
  listOrgSkillVersions,
  orgSkillDetailQueryKey,
  orgSkillsQueryKey,
  orgSkillVersionsQueryKey,
  personalSkillDetailQueryKey,
  rollbackOrgSkill,
  updateOrgSkill,
  updatePersonalSkill,
} from '@/shared/api/org-skills';
import { skillProposalsQuery } from '@/shared/api/skill-proposals';
import { alert, type DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { SkillEditorFields } from './skill-editor-fields';
import { SkillEditorFiles } from './skill-editor-files';
import { SkillEditorHistory } from './skill-editor-history';

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

export type SkillScope = 'org' | 'personal';

export interface SkillEditorData {
  orgId: string;
  scope: SkillScope;
  /** Present when editing an existing skill; omitted when creating a new one. */
  name?: string;
}

export function SkillEditorDialog({
  data,
  onResolve,
}: DialogComponentProps<boolean, SkillEditorData>) {
  const orgId = data?.orgId ?? '';
  const scope = data?.scope ?? 'org';
  const existingName = data?.name ?? '';
  const isCreate = existingName.length === 0;
  const isPersonal = scope === 'personal';
  const name = existingName;
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: isPersonal
      ? personalSkillDetailQueryKey(orgId, name)
      : orgSkillDetailQueryKey(orgId, name),
    queryFn: () => (isPersonal ? getPersonalSkill(orgId, name) : getOrgSkill(orgId, name)),
    enabled: Boolean(orgId) && Boolean(name) && !isCreate,
  });
  const versionsQuery = useQuery({
    queryKey: orgSkillVersionsQueryKey(orgId, name),
    queryFn: () => listOrgSkillVersions(orgId, name),
    enabled: Boolean(orgId) && Boolean(name) && !isCreate && !isPersonal,
  });
  const proposalsQuery = useQuery({
    ...skillProposalsQuery(orgId, { skillName: name }),
    enabled: Boolean(orgId) && Boolean(name) && !isCreate && !isPersonal,
  });
  const [skillName, setSkillName] = useState('');
  const [description, setDescription] = useState('');
  const [whenToUse, setWhenToUse] = useState('');
  const [instructions, setInstructions] = useState('');
  const [files, setFiles] = useState<SkillFileContent[]>([]);
  const [note, setNote] = useState('');
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [initializedVersion, setInitializedVersion] = useState<number | null>(null);

  const detail = detailQuery.data;
  useEffect(() => {
    if (!detail || initializedVersion === detail.version) {
      return;
    }
    setDescription(detail.skill.description);
    setWhenToUse(detail.skill.whenToUse ?? '');
    setInstructions(detail.instructions);
    setFiles(detail.files.map((file) => ({ ...file })));
    setInitializedVersion(detail.version);
  }, [detail, initializedVersion]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orgSkillsQueryKey(orgId) }),
      ...(!isCreate && isPersonal
        ? [queryClient.invalidateQueries({ queryKey: personalSkillDetailQueryKey(orgId, name) })]
        : []),
      ...(!isCreate && !isPersonal
        ? [
            queryClient.invalidateQueries({ queryKey: orgSkillDetailQueryKey(orgId, name) }),
            queryClient.invalidateQueries({ queryKey: orgSkillVersionsQueryKey(orgId, name) }),
          ]
        : []),
    ]);
  };

  const create = useMutation({
    mutationFn: (body: CreateOrgSkillBody) =>
      isPersonal ? createPersonalSkill(orgId, body) : createOrgSkill(orgId, body),
    onSuccess: async (result) => {
      await invalidate();
      toast.add({
        title: isPersonal ? 'Personal skill created' : 'Skill created',
        description: result.skill.name,
      });
      onResolve?.(true);
    },
    onError: (error) =>
      toast.add({
        title: isPersonal ? 'Could not create personal skill' : 'Could not create skill',
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });

  const save = useMutation({
    mutationFn: (body: UpdateOrgSkillBody) =>
      isPersonal ? updatePersonalSkill(orgId, name, body) : updateOrgSkill(orgId, name, body),
    onSuccess: async (result) => {
      await invalidate();
      setInitializedVersion(result.version);
      setNote('');
      toast.add({
        title: isPersonal ? 'Personal skill saved' : 'Skill saved',
        description: isPersonal ? name : `${name} · v${result.version}`,
      });
      onResolve?.(true);
    },
    onError: (error) =>
      toast.add({
        title: isPersonal ? 'Could not save personal skill' : 'Could not save skill',
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });

  const rollback = useMutation({
    mutationFn: (version: number) => rollbackOrgSkill(orgId, name, { version }),
    onSuccess: async (result) => {
      setDescription(result.skill.description);
      setWhenToUse(result.skill.whenToUse ?? '');
      setInstructions(result.instructions);
      setFiles(result.files.map((file) => ({ ...file })));
      setInitializedVersion(result.version);
      await invalidate();
      toast.add({
        title: 'Skill restored',
        description: `${name} · v${result.version}`,
      });
    },
    onError: (error) =>
      toast.add({
        title: 'Could not restore skill',
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });

  const versions = versionsQuery.data?.versions ?? [];
  const proposals = proposalsQuery.data?.proposals ?? [];
  const busy = create.isPending || save.isPending || rollback.isPending;
  const submit = () => {
    const trimmedName = skillName.trim();
    if (isCreate && !SKILL_NAME_RE.test(trimmedName)) {
      toast.add({
        title: 'Invalid skill name',
        description: 'Use kebab-case ([a-z0-9][a-z0-9-]*), e.g. writing-plans',
      });
      return;
    }
    if (
      description.trim().length === 0 ||
      whenToUse.trim().length === 0 ||
      instructions.trim().length === 0
    ) {
      toast.add({ title: 'Description, when to use and instructions are required' });
      return;
    }
    const fileList = files.map((file) => ({ path: file.path.trim(), content: file.content }));
    if (isCreate) {
      create.mutate({
        name: trimmedName,
        description: description.trim(),
        whenToUse: whenToUse.trim(),
        instructions: instructions.trim(),
        ...(fileList.length > 0 ? { files: fileList } : {}),
      });
      return;
    }
    save.mutate({
      description: description.trim(),
      whenToUse: whenToUse.trim(),
      instructions: instructions.trim(),
      files: fileList,
      ...(!isPersonal && note.trim().length > 0 ? { note: note.trim() } : {}),
    });
  };
  const addFile = () => {
    setFiles((current) => [
      ...current,
      { path: `references/file-${current.length + 1}.md`, content: '' },
    ]);
  };
  const updateFile = (index: number, patch: Partial<SkillFileContent>) => {
    setFiles((current) => current.map((file, i) => (i === index ? { ...file, ...patch } : file)));
  };
  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, i) => i !== index));
  };
  const restore = (version: number) => {
    void alert
      .confirm({
        title: `Restore version ${version}?`,
        description: `The current skill content is kept in history; version ${version} becomes a new version.`,
        confirmText: 'Restore',
        variant: 'destructive',
        testId: 'skill-restore-confirm',
      })
      .then((ok) => {
        if (ok) {
          rollback.mutate(version);
        }
      });
  };

  if (!isCreate && detailQuery.isPending) {
    return <p className="text-muted-foreground text-xs">Loading skill…</p>;
  }
  if (!isCreate && (detailQuery.isError || !detail)) {
    return (
      <p className="text-destructive text-xs">
        {detailQuery.error instanceof Error
          ? detailQuery.error.message
          : 'Skill could not be loaded.'}
      </p>
    );
  }

  let saveLabel = isPersonal ? 'Save changes' : 'Save version';
  if (isCreate) {
    saveLabel = create.isPending ? 'Creating…' : 'Create skill';
  } else if (save.isPending) {
    saveLabel = 'Saving…';
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="skill-editor">
      <Tabs defaultValue="edit" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList>
          <TabsTrigger value="edit">Instructions</TabsTrigger>
          <TabsTrigger value="files">Files ({files.length})</TabsTrigger>
          {!isCreate && !isPersonal ? (
            <TabsTrigger value="history">History ({versions.length})</TabsTrigger>
          ) : null}
        </TabsList>
        <TabsContent value="edit" className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <SkillEditorFields
            isCreate={isCreate}
            isPersonal={isPersonal}
            skillName={skillName}
            onSkillNameChange={setSkillName}
            description={description}
            onDescriptionChange={setDescription}
            whenToUse={whenToUse}
            onWhenToUseChange={setWhenToUse}
            instructions={instructions}
            onInstructionsChange={setInstructions}
            showNote={!isCreate && !isPersonal}
            note={note}
            onNoteChange={setNote}
          />
        </TabsContent>
        <TabsContent value="files" className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          <SkillEditorFiles
            files={files}
            onAdd={addFile}
            onUpdate={updateFile}
            onRemove={removeFile}
          />
        </TabsContent>
        {!isCreate && !isPersonal ? (
          <TabsContent value="history" className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            <SkillEditorHistory
              orgId={orgId}
              name={name}
              currentVersion={detail?.version}
              versions={versions}
              proposals={proposals}
              busy={busy}
              selectedVersion={selectedVersion}
              onSelectVersion={setSelectedVersion}
              onRestore={restore}
            />
          </TabsContent>
        ) : null}
      </Tabs>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
          {isCreate ? 'Cancel' : 'Close'}
        </Button>
        <Button type="button" disabled={busy} onClick={submit} data-testid="skill-editor-save">
          {saveLabel}
        </Button>
      </DialogFooter>
    </div>
  );
}
