import type { OrgSkillVersion, SkillFileContent, UpdateOrgSkillBody } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePlus2Icon, RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  getOrgSkill,
  getOrgSkillVersion,
  listOrgSkillVersions,
  orgSkillDetailQueryKey,
  orgSkillsQueryKey,
  orgSkillVersionsQueryKey,
  rollbackOrgSkill,
  updateOrgSkill,
} from '@/shared/api/org-skills';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { alert, type DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { LineDiffView } from '@/shared/ui/line-diff-view';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';

const ONE_PAGE_CHARS = 8000;

interface SkillEditorData {
  orgId: string;
  name: string;
}

export function SkillEditorDialog({
  data,
  onResolve,
}: DialogComponentProps<boolean, SkillEditorData>) {
  const orgId = data?.orgId ?? '';
  const name = data?.name ?? '';
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: orgSkillDetailQueryKey(orgId, name),
    queryFn: () => getOrgSkill(orgId, name),
    enabled: Boolean(orgId) && Boolean(name),
  });
  const versionsQuery = useQuery({
    queryKey: orgSkillVersionsQueryKey(orgId, name),
    queryFn: () => listOrgSkillVersions(orgId, name),
    enabled: Boolean(orgId) && Boolean(name),
  });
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
      queryClient.invalidateQueries({ queryKey: orgSkillDetailQueryKey(orgId, name) }),
      queryClient.invalidateQueries({ queryKey: orgSkillVersionsQueryKey(orgId, name) }),
      queryClient.invalidateQueries({ queryKey: orgSkillsQueryKey(orgId) }),
    ]);
  };

  const save = useMutation({
    mutationFn: (body: UpdateOrgSkillBody) => updateOrgSkill(orgId, name, body),
    onSuccess: async (result) => {
      await invalidate();
      setInitializedVersion(result.version);
      setNote('');
      toast.add({ title: 'Skill saved', description: `${name} · v${result.version}` });
      onResolve?.(true);
    },
    onError: (error) =>
      toast.add({
        title: 'Could not save skill',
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
  const busy = save.isPending || rollback.isPending;
  const submit = () => {
    if (
      description.trim().length === 0 ||
      whenToUse.trim().length === 0 ||
      instructions.trim().length === 0
    ) {
      toast.add({ title: 'Description, when to use and instructions are required' });
      return;
    }
    save.mutate({
      description: description.trim(),
      whenToUse: whenToUse.trim(),
      instructions: instructions.trim(),
      files: files.map((file) => ({ path: file.path.trim(), content: file.content })),
      ...(note.trim().length > 0 ? { note: note.trim() } : {}),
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

  if (detailQuery.isPending) {
    return <p className="text-muted-foreground text-xs">Loading skill…</p>;
  }
  if (detailQuery.isError || !detail) {
    return (
      <p className="text-destructive text-xs">
        {detailQuery.error instanceof Error
          ? detailQuery.error.message
          : 'Skill could not be loaded.'}
      </p>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="skill-editor">
      <Tabs defaultValue="edit" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList>
          <TabsTrigger value="edit">Instructions</TabsTrigger>
          <TabsTrigger value="files">Files ({files.length})</TabsTrigger>
          <TabsTrigger value="history">History ({versions.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="edit" className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <div className="flex flex-col gap-1">
            <label htmlFor="edit-skill-description" className="font-medium text-xs">
              Description
            </label>
            <Input
              id="edit-skill-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              data-testid="edit-skill-description"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit-skill-when" className="font-medium text-xs">
              When to use
            </label>
            <Input
              id="edit-skill-when"
              value={whenToUse}
              maxLength={500}
              onChange={(event) => setWhenToUse(event.target.value)}
              data-testid="edit-skill-when"
            />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="edit-skill-instructions" className="font-medium text-xs">
                Instructions
              </label>
              <span
                className={
                  instructions.length > ONE_PAGE_CHARS
                    ? 'font-mono text-[10px] text-status-warn'
                    : 'font-mono text-[10px] text-muted-foreground'
                }
                data-testid="edit-skill-size"
              >
                {instructions.length} chars
                {instructions.length > ONE_PAGE_CHARS
                  ? ' · longer than one page, move detail into Files'
                  : ''}
              </span>
            </div>
            <Textarea
              id="edit-skill-instructions"
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              className="min-h-64 resize-y font-mono text-xs leading-relaxed"
              data-testid="edit-skill-instructions"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit-skill-note" className="font-medium text-xs">
              Change note (optional)
            </label>
            <Input
              id="edit-skill-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Why this version changed"
              data-testid="edit-skill-note"
            />
          </div>
        </TabsContent>
        <TabsContent value="files" className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {files.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              No supporting files. Keep long references next to SKILL.md and load them with
              load_skill.
            </p>
          ) : null}
          {files.map((file, index) => (
            <div
              key={index}
              className="flex flex-col gap-1 rounded-lg border p-2"
              data-testid={`skill-file-${index}`}
            >
              <div className="flex items-center gap-2">
                <Input
                  value={file.path}
                  className="font-mono text-xs"
                  aria-label={`File ${index + 1} path`}
                  onChange={(event) => updateFile(index, { path: event.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove file ${index + 1}`}
                  onClick={() => removeFile(index)}
                >
                  <Trash2Icon />
                </Button>
              </div>
              <Textarea
                value={file.content}
                aria-label={`File ${index + 1} content`}
                className="min-h-24 resize-y font-mono text-xs"
                onChange={(event) => updateFile(index, { content: event.target.value })}
              />
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={addFile}>
            <FilePlus2Icon data-icon="inline-start" />
            Add file
          </Button>
        </TabsContent>
        <TabsContent value="history" className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {versions.length === 0 ? (
            <p className="text-muted-foreground text-xs">No versions yet.</p>
          ) : null}
          <ul className="flex flex-col gap-1.5">
            {[...versions].reverse().map((version) => (
              <li
                key={version.version}
                className="flex items-center gap-2 rounded-lg border px-2.5 py-2"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs">
                    v{version.version} · {version.source}
                    {version.note ? ` · ${version.note}` : ''}
                  </span>
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {version.author} · {relativeTimeText(version.createdAt)} ·{' '}
                    {version.instructionsChars} chars
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setSelectedVersion(version.version)}
                  data-testid={`skill-version-view-${version.version}`}
                >
                  View
                </Button>
                {version.version !== detail.version ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    onClick={() => restore(version.version)}
                    data-testid={`skill-version-restore-${version.version}`}
                  >
                    <RotateCcwIcon data-icon="inline-start" />
                    Restore
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {selectedVersion !== null ? (
            <SkillVersionView orgId={orgId} name={name} version={selectedVersion} />
          ) : null}
        </TabsContent>
      </Tabs>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
          Close
        </Button>
        <Button type="button" disabled={busy} onClick={submit} data-testid="skill-editor-save">
          {save.isPending ? 'Saving…' : 'Save version'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function SkillVersionView({
  orgId,
  name,
  version,
}: {
  orgId: string;
  name: string;
  version: number;
}) {
  const currentQuery = useQuery({
    queryKey: ['orgs', orgId, 'skills', 'version', name, version] as const,
    queryFn: () => getOrgSkillVersion(orgId, name, version),
  });
  const previousQuery = useQuery({
    queryKey: ['orgs', orgId, 'skills', 'version', name, version - 1] as const,
    queryFn: () => getOrgSkillVersion(orgId, name, version - 1),
    enabled: version > 1,
    retry: false,
  });
  const current = currentQuery.data?.version;
  const previous = version > 1 ? previousQuery.data?.version : undefined;
  const changes = useMemo(() => {
    if (!current) {
      return [];
    }
    return diffVersion(previous, current);
  }, [current, previous]);
  if (!current) {
    return (
      <p className="text-muted-foreground text-xs">
        {currentQuery.isError ? 'Version could not be loaded.' : 'Loading version…'}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-2.5" data-testid="skill-version-diff">
      <div className="text-muted-foreground text-xs">
        Diff v{previous?.version ?? 0} → v{current.version}
      </div>
      {changes.length === 0 ? <p className="text-muted-foreground text-xs">No changes.</p> : null}
      {changes.map((change) => (
        <div key={change.label} className="flex flex-col gap-1">
          <span className="font-medium text-[11px]">{change.label}</span>
          <LineDiffView before={change.before} after={change.after} className="max-h-56" />
        </div>
      ))}
    </div>
  );
}

function diffVersion(
  previous: OrgSkillVersion | undefined,
  current: OrgSkillVersion,
): { label: string; before: string; after: string }[] {
  const changes: { label: string; before: string; after: string }[] = [];
  const before = previous ?? {
    description: '',
    whenToUse: '',
    instructions: '',
    files: [],
  };
  if (before.description !== current.description) {
    changes.push({ label: 'Description', before: before.description, after: current.description });
  }
  if ((before.whenToUse ?? '') !== (current.whenToUse ?? '')) {
    changes.push({
      label: 'When to use',
      before: before.whenToUse ?? '',
      after: current.whenToUse ?? '',
    });
  }
  if (before.instructions !== current.instructions) {
    changes.push({
      label: 'Instructions',
      before: before.instructions,
      after: current.instructions,
    });
  }
  const beforeFiles = new Map(before.files.map((file) => [file.path, file.content]));
  const afterFiles = new Map(current.files.map((file) => [file.path, file.content]));
  for (const path of [...new Set([...beforeFiles.keys(), ...afterFiles.keys()])].sort()) {
    const left = beforeFiles.get(path) ?? '';
    const right = afterFiles.get(path) ?? '';
    if (left !== right) {
      changes.push({ label: `File ${path}`, before: left, after: right });
    }
  }
  return changes;
}
