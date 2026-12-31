import type { WorkflowDefinition, WorkflowSpec, WorkflowVersion } from '@harnesys/contracts';
import { defaultWorkflowSpec } from '../model/workflow-catalog';
import { formatWorkflowSpecJson } from '../model/workflow-editor-model';

export type DetailTab = 'graph' | 'runs' | 'settings';

export type WorkflowSaveAction = 'save' | 'publish' | 'saved';

export interface WorkflowSaveActionState {
  draft?: { contentHash: string } | null;
  activeVersion?: { contentHash: string } | null;
}

export function workflowSaveActionOf(
  dirty: boolean,
  definition: WorkflowSaveActionState,
  draftVersion: { contentHash: string } | undefined,
): WorkflowSaveAction {
  if (dirty) {
    return 'save';
  }
  const draft = definition.draft ?? draftVersion ?? null;
  if (draft === null) {
    return 'saved';
  }
  const activeHash = definition.activeVersion?.contentHash;
  if (activeHash !== undefined && draft.contentHash === activeHash) {
    return 'saved';
  }
  return 'publish';
}

export function definitionSpecKey(
  definition: WorkflowDefinition,
  draftVersionHash: string | undefined,
): string {
  const hash =
    definition.draft?.contentHash ??
    draftVersionHash ??
    definition.activeVersion?.contentHash ??
    definition.updatedAt;
  return `${definition.id}:${hash}`;
}

export function resolveInitialSpec(
  definition: WorkflowDefinition | undefined,
  draftVersion: WorkflowVersion | undefined,
  workflowId: string,
): WorkflowSpec | null {
  if (definition === undefined) {
    return null;
  }
  return (
    definition.draft?.spec ??
    draftVersion?.spec ??
    definition.activeVersion?.spec ??
    defaultWorkflowSpec(definition.name || workflowId)
  );
}

export function mergeVersionFallback(definition: WorkflowDefinition): WorkflowVersion[] {
  if (definition.activeVersion) {
    return [definition.activeVersion];
  }
  if (definition.draft) {
    return [definition.draft];
  }
  return [];
}

export interface WorkflowPublishVersionState {
  draft?: { versionNumber: number } | null;
  activeVersion?: { versionNumber: number } | null;
  latestVersionNumber?: number | null;
}

export function nextWorkflowPublishVersion(
  definition: WorkflowPublishVersionState,
  versions: readonly Pick<WorkflowVersion, 'versionNumber' | 'status'>[],
): number {
  const draftNumbers = [
    ...(definition.draft === null || definition.draft === undefined
      ? []
      : [definition.draft.versionNumber]),
    ...versions
      .filter((version) => version.status === 'draft')
      .map((version) => version.versionNumber),
  ];
  if (draftNumbers.length > 0) {
    return Math.max(...draftNumbers);
  }
  const knownNumbers = [
    definition.activeVersion?.versionNumber,
    definition.latestVersionNumber,
    ...versions.map((version) => version.versionNumber),
  ].filter((value): value is number => typeof value === 'number');
  return Math.max(0, ...knownNumbers) + 1;
}

export interface EditorSpecSnapshot {
  spec: WorkflowSpec;
  key: string;
  dirty: boolean;
}

export function reconcileEditorSpecAfterMutation(
  current: EditorSpecSnapshot | null,
  submittedSpec: WorkflowSpec,
  nextDefinition: WorkflowDefinition,
  draftVersionHash: string | undefined,
): EditorSpecSnapshot | null {
  if (current === null) {
    return current;
  }
  const submittedStillCurrent =
    formatWorkflowSpecJson(current.spec) === formatWorkflowSpecJson(submittedSpec);
  return {
    spec: current.spec,
    key: definitionSpecKey(nextDefinition, draftVersionHash),
    dirty: !submittedStillCurrent,
  };
}

export function detailTabOf(value: string): DetailTab {
  if (value === 'runs') {
    return 'runs';
  }
  if (value === 'settings') {
    return 'settings';
  }
  return 'graph';
}
