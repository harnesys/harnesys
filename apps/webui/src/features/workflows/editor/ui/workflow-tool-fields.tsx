import type { ToolNode, WorkflowJsonSchema } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  errorsFromJsonSchemaIssues,
  isPlainJsonObject,
  JsonSchemaForm,
  type JsonSchemaFormErrors,
  validateWorkflowInputs,
} from '@/features/workflows/common';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgToolsQuery } from '@/shared/api/org-capabilities';
import { Button } from '@/shared/ui/button';
import { JsonInspectorField, SchemaInspectorField } from './workflow-inspector-data-fields';
import { SelectInspectorField, TextInspectorField } from './workflow-inspector-fields';

export function ToolFields({
  node,
  orgId,
  section,
  onChange,
}: {
  node: ToolNode;
  orgId?: string;
  section?: 'tool' | 'parameters';
  onChange: (node: ToolNode) => void;
}) {
  const showTool = section === undefined || section === 'tool';
  const showParameters = section === undefined || section === 'parameters';
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const toolsQuery = useQuery({ ...orgToolsQuery(activeOrgId), enabled: Boolean(activeOrgId) });
  const tools = useMemo(() => toolsQuery.data?.tools ?? [], [toolsQuery.data]);
  const selected = tools.find((tool) => tool.name === node.name);
  const toolOutputSchema = selected?.outputSchema as WorkflowJsonSchema | undefined;
  const toolInputSchema = selected?.inputSchema as WorkflowJsonSchema | undefined;
  const hasInputSchema =
    toolInputSchema !== undefined &&
    isPlainJsonObject(toolInputSchema) &&
    isPlainJsonObject(toolInputSchema.properties) &&
    Object.keys(toolInputSchema.properties).length > 0;
  const [jsonOverride, setJsonOverride] = useState<{ tool: string; json: boolean } | null>(null);
  const jsonMode = jsonOverride?.tool === node.name ? jsonOverride.json : false;
  const [errors, setErrors] = useState<JsonSchemaFormErrors>({});
  const selectItems = tools
    .map((tool) => ({ value: tool.name, label: tool.name, disabled: false }))
    .sort((left, right) => left.label.localeCompare(right.label));
  if (node.name.length > 0 && !selectItems.some((item) => item.value === node.name)) {
    selectItems.unshift({
      value: node.name,
      label: `${node.name} (not in catalog)`,
      disabled: false,
    });
  }
  const applyTool = (name: string) => {
    const next: ToolNode = { ...node, name };
    const tool = tools.find((candidate) => candidate.name === name);
    if (tool?.outputSchema !== undefined) {
      next.outputSchema = tool.outputSchema as WorkflowJsonSchema;
    }
    setErrors({});
    onChange(next);
  };
  const onInputChange = (next: unknown) => {
    if (!isPlainJsonObject(next)) {
      return;
    }
    if (toolInputSchema !== undefined) {
      setErrors(errorsFromJsonSchemaIssues(validateWorkflowInputs(toolInputSchema, next)));
    }
    onChange({ ...node, input: next });
  };
  const showForm = hasInputSchema && !jsonMode;
  return (
    <div className="flex flex-col gap-2.5" data-testid="wf-node-tool-section">
      {showTool ? (
        <>
          {selectItems.length > 0 ? (
            <SelectInspectorField
              id="wf-node-tool-select"
              label="Tool"
              value={node.name}
              items={selectItems}
              placeholder="Select a tool"
              description={
                toolsQuery.isPending
                  ? 'Loading the organization tool catalog…'
                  : 'Pack and add-on tools from this organization.'
              }
              onChange={applyTool}
            />
          ) : null}
          {orgId === undefined || activeOrgId === '' || toolsQuery.isError ? (
            <TextInspectorField
              id="wf-node-tool-name"
              label="Tool name"
              value={node.name}
              mono
              placeholder="github__list_issues"
              onChange={(value) => onChange({ ...node, name: value })}
            />
          ) : (
            <details className="rounded-md border border-border/60 px-2 py-1.5">
              <summary className="cursor-pointer text-[11px] text-muted-foreground">
                Custom or MCP tool name
              </summary>
              <div className="pt-2">
                <TextInspectorField
                  id="wf-node-tool-name"
                  label="Exact tool name"
                  value={node.name}
                  mono
                  placeholder="mcp_server__tool_name"
                  onChange={(value) => onChange({ ...node, name: value })}
                />
              </div>
            </details>
          )}
          {selected?.description !== undefined ? (
            <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
              {selected.description}
            </p>
          ) : null}
        </>
      ) : null}
      {showParameters ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              Parameters
            </span>
            {hasInputSchema ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setJsonOverride({ tool: node.name, json: !jsonMode })}
              >
                {jsonMode ? 'Use form' : 'Edit JSON'}
              </Button>
            ) : null}
          </div>
          {showForm && toolInputSchema !== undefined ? (
            <JsonSchemaForm
              schema={toolInputSchema}
              value={node.input}
              onChange={onInputChange}
              errors={errors}
              idPrefix="wf-node-tool-input"
              testId="wf-node-tool-input-form"
            />
          ) : (
            <JsonInspectorField
              id="wf-node-tool-input"
              label="Input (JSON)"
              value={node.input}
              onChange={(value) =>
                onChange({ ...node, input: isPlainJsonObject(value) ? value : { value } })
              }
              description={
                selected === undefined
                  ? 'Pick a catalog tool to load its parameter form and output schema.'
                  : 'No input schema is available for this tool; edit the JSON object directly.'
              }
            />
          )}
          {selected !== undefined && toolOutputSchema === undefined ? (
            <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
              This tool does not publish an output schema; declare one to validate its result.
            </p>
          ) : null}
          {toolOutputSchema !== undefined &&
          JSON.stringify(node.outputSchema) !== JSON.stringify(toolOutputSchema) ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onChange({ ...node, outputSchema: toolOutputSchema })}
            >
              Use tool output schema
            </Button>
          ) : null}
          {selected?.outputSchema !== undefined ? (
            <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
              Output schema was loaded from the selected tool; edit it below if needed.
            </p>
          ) : null}
          <SchemaInspectorField
            id="wf-node-tool-output-schema"
            label="Output schema"
            value={node.outputSchema}
            onChange={(value) => onChange({ ...node, outputSchema: value })}
          />
        </>
      ) : null}
    </div>
  );
}
