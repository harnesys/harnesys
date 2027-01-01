import type { SubflowNode } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { listWorkflowVersions, workflowVersionsQueryKey } from '@/shared/api/workflows';
import type { WorkflowOption } from '../model/workflow-editor-types';
import {
  subflowVersionIdFromSelectValue,
  subflowVersionOptions,
  subflowVersionSelectValue,
} from '../model/workflow-subflow-catalog';
import { JsonInspectorField } from './workflow-inspector-data-fields';
import { SelectInspectorField } from './workflow-inspector-fields';

export function SubflowFields({
  node,
  workflowOptions,
  orgId,
  section,
  onChange,
}: {
  node: SubflowNode;
  workflowOptions: readonly WorkflowOption[];
  orgId?: string;
  section?: 'target' | 'inputs';
  onChange: (node: SubflowNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const showTarget = section === undefined || section === 'target';
  const showInputs = section === undefined || section === 'inputs';
  const versionsEnabled = showTarget && activeOrgId.length > 0 && node.workflowId.length > 0;
  const versionsQuery = useQuery({
    queryKey: workflowVersionsQueryKey(activeOrgId, node.workflowId),
    queryFn: () => listWorkflowVersions(activeOrgId, node.workflowId),
    enabled: versionsEnabled,
  });
  const versionsLoading = versionsEnabled && versionsQuery.isPending;
  const items = workflowOptions.some((option) => option.id === node.workflowId)
    ? workflowOptions.map((option) => ({ value: option.id, label: option.name }))
    : [
        ...workflowOptions.map((option) => ({ value: option.id, label: option.name })),
        { value: node.workflowId, label: `Unknown workflow ${node.workflowId.slice(0, 8)}…` },
      ];
  const versionItems = subflowVersionOptions(versionsQuery.data ?? [], node.versionId, {
    loading: versionsLoading,
  });
  let versionDescription: ReactNode;
  if (versionsEnabled && versionsQuery.isError) {
    versionDescription = (
      <span className="text-destructive">Could not load versions for this workflow.</span>
    );
  } else if (versionsLoading) {
    versionDescription = 'Loading versions…';
  }
  return (
    <div className="flex flex-col gap-2.5">
      {showTarget ? (
        <>
          <SelectInspectorField
            id="wf-node-subflow-workflow"
            label="Workflow"
            value={node.workflowId}
            items={items}
            onChange={(value) => {
              const { versionId: _versionId, ...rest } = node;
              onChange({ ...rest, workflowId: value });
            }}
          />
          <SelectInspectorField
            id="wf-node-subflow-version"
            label="Version"
            value={subflowVersionSelectValue(node.versionId)}
            items={versionItems}
            description={versionDescription}
            onChange={(value) => {
              const versionId = subflowVersionIdFromSelectValue(value);
              if (versionId === undefined) {
                const { versionId: _versionId, ...rest } = node;
                onChange(rest);
                return;
              }
              onChange({ ...node, versionId });
            }}
          />
        </>
      ) : null}
      {showInputs ? (
        <JsonInspectorField
          id="wf-node-subflow-inputs"
          label="Inputs"
          value={node.inputs}
          onChange={(value) => onChange({ ...node, inputs: value as Record<string, unknown> })}
        />
      ) : null}
    </div>
  );
}
