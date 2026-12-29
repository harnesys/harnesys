import type { editor } from 'monaco-editor';
import { attachLspBridge, type LspBridge, offerLspInstall } from '@/features/lsp-bridge';
import { getActiveOrgId } from '@/shared/api/active-org';
import type { Monaco } from '@/shared/lib/monaco';
import { toModelPath } from '@/widgets/file-pane/model/editor-setup';

export interface DiffLspSlot {
  current: LspBridge | null;
  key: string | null;
}

export function releaseDiffLsp(slot: DiffLspSlot): void {
  slot.current?.dispose();
  slot.current = null;
  slot.key = null;
}

export function bindEditorDiffLsp(
  monaco: Monaco,
  diffEditor: editor.IStandaloneDiffEditor | null,
  slot: DiffLspSlot,
  target: { projectId: string; path: string; worktreeId?: string },
): void {
  bindDiffLsp({
    monaco,
    editor: diffEditor,
    slot,
    orgId: getActiveOrgId(),
    projectId: target.projectId,
    path: target.path,
    ...(target.worktreeId ? { worktreeId: target.worktreeId } : {}),
  });
}

function bindDiffLsp(input: {
  monaco: Monaco;
  editor: editor.IStandaloneDiffEditor | null;
  slot: DiffLspSlot;
  orgId: string | null;
  projectId: string;
  path: string;
  worktreeId?: string;
}): void {
  const modifiedModel = input.editor?.getModel()?.modified;
  if (!input.orgId || !modifiedModel) {
    releaseDiffLsp(input.slot);
    return;
  }
  const key = diffLspKey({
    orgId: input.orgId,
    projectId: input.projectId,
    path: input.path,
    worktreeId: input.worktreeId,
    modelId: modifiedModel.id,
  });
  if (input.slot.current && input.slot.key === key) {
    return;
  }
  releaseDiffLsp(input.slot);
  input.slot.key = key;
  input.slot.current = attachDiffLsp({
    monaco: input.monaco,
    model: modifiedModel,
    orgId: input.orgId,
    projectId: input.projectId,
    path: input.path,
    ...(input.worktreeId ? { worktreeId: input.worktreeId } : {}),
  });
}

function diffLspKey(input: {
  orgId: string;
  projectId: string;
  path: string;
  worktreeId?: string;
  modelId: string;
}): string {
  return `${input.orgId}:${input.projectId}:${input.worktreeId ?? ''}:${input.path}:${input.modelId}`;
}

function attachDiffLsp(input: {
  monaco: Monaco;
  model: editor.ITextModel;
  orgId: string;
  projectId: string;
  path: string;
  worktreeId?: string;
}): LspBridge {
  const fileModel = input.monaco.editor.getModel(input.monaco.Uri.parse(toModelPath(input.path)));
  const editorOwnsDocument =
    fileModel !== null && fileModel.uri.toString() !== input.model.uri.toString();
  return attachLspBridge({
    orgId: input.orgId,
    sourceId: input.projectId,
    ...(input.worktreeId ? { worktreeId: input.worktreeId } : {}),
    path: input.path,
    monaco: input.monaco,
    model: input.model,
    suspendBuiltinNow: true,
    syncDocument: !editorOwnsDocument,
    onStatus: () => {},
    onGap: (gap) => {
      if (!gap.usable && gap.candidate) {
        offerLspInstall(input.orgId, gap.candidate);
      }
    },
  });
}
