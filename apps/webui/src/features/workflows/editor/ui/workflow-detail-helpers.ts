import type { WorkflowDefinition, WorkflowSpec, WorkflowVersion } from '@harnesys/contracts';
import { defaultWorkflowSpec } from '../model/workflow-catalog';

export type DetailTab = 'graph' | 'runs' | 'settings';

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

export function detailTabOf(value: string): DetailTab {
  if (value === 'runs') {
    return 'runs';
  }
  if (value === 'settings') {
    return 'settings';
  }
  return 'graph';
}
