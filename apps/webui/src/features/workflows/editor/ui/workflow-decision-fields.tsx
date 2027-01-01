import type { DecisionNode } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { providersQuery } from '@/shared/api/providers';
import { FieldError } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import {
  decisionModelLabel,
  decisionModelOptions,
  decisionModelOptionValue,
  decisionStateMode,
  decisionStateTextError,
  ORG_DECISION_MODEL_VALUE,
  parseDecisionModelOptionValue,
  parseDecisionStateJson,
} from '../model/workflow-decision';
import { DecisionImagesField } from './workflow-decision-images';
import { DecisionQuestionsField } from './workflow-decision-questions';
import { InspectorField, SelectInspectorField } from './workflow-inspector-fields';

export function DecisionGeneralFields({
  node,
  orgId,
  onChange,
}: {
  node: DecisionNode;
  orgId?: string;
  onChange: (node: DecisionNode) => void;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="wf-node-decision-general">
      <DecisionModelField node={node} orgId={orgId} onChange={onChange} />
      <DecisionStateField node={node} onChange={onChange} />
    </div>
  );
}

export function DecisionQuestionsFields({
  node,
  onChange,
}: {
  node: DecisionNode;
  onChange: (node: DecisionNode) => void;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="wf-node-decision-questions-section">
      <DecisionQuestionsField node={node} onChange={onChange} />
      <DecisionImagesField node={node} onChange={onChange} />
    </div>
  );
}

function DecisionModelField({
  node,
  orgId,
  onChange,
}: {
  node: DecisionNode;
  orgId?: string;
  onChange: (node: DecisionNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const providersResult = useQuery({
    ...providersQuery(activeOrgId),
    enabled: Boolean(activeOrgId),
  });
  const options = decisionModelOptions(providersResult.data ?? []);
  const currentValue =
    node.model === undefined ? ORG_DECISION_MODEL_VALUE : decisionModelOptionValue(node.model);
  const attached = options.some((option) => option.value === currentValue);
  const items = [
    { value: ORG_DECISION_MODEL_VALUE, label: 'Org decision model (default)' },
    ...options.map((option) => ({
      value: option.value,
      label: option.enabled ? option.label : `${option.label} — provider disabled`,
      disabled: !option.enabled,
    })),
  ];
  if (node.model !== undefined && !attached) {
    items.push({
      value: currentValue,
      label: `${decisionModelLabel(node.model)} (not attached)`,
    });
  }
  const noModels = providersResult.isSuccess && options.length === 0;
  return (
    <SelectInspectorField
      id="wf-node-decision-model"
      label="Model"
      value={currentValue}
      items={items}
      description={
        noModels ? (
          <span className="text-destructive">
            No decision model is attached. Attach a model of kind Decision in Settings →
            Integrations → Providers.
          </span>
        ) : (
          'Uses the org decision model unless pinned for this step.'
        )
      }
      onChange={(value) => {
        if (value === ORG_DECISION_MODEL_VALUE) {
          const { model: _model, ...rest } = node;
          onChange(rest);
          return;
        }
        const parsed = parseDecisionModelOptionValue(value);
        if (parsed === null) {
          return;
        }
        onChange({ ...node, model: parsed });
      }}
    />
  );
}

function DecisionStateField({
  node,
  onChange,
}: {
  node: DecisionNode;
  onChange: (node: DecisionNode) => void;
}) {
  const [mode, setMode] = useState<'text' | 'json'>(() => decisionStateMode(node.state));
  const initialText =
    typeof node.state === 'string' ? node.state : JSON.stringify(node.state, null, 2);
  const [textValue, setTextValue] = useState(initialText);
  const [jsonText, setJsonText] = useState(initialText);
  const [error, setError] = useState<string | null>(() =>
    typeof node.state === 'string' ? decisionStateTextError(node.state) : null,
  );

  const switchMode = (next: 'text' | 'json') => {
    if (next === mode) {
      return;
    }
    setMode(next);
    if (next === 'text') {
      const nextText =
        typeof node.state === 'string' ? node.state : JSON.stringify(node.state, null, 2);
      setTextValue(nextText);
      setError(decisionStateTextError(nextText));
      if (typeof node.state !== 'string') {
        onChange({ ...node, state: nextText });
      }
      return;
    }
    if (typeof node.state !== 'string') {
      setJsonText(JSON.stringify(node.state, null, 2));
      setError(null);
      return;
    }
    const parsed = parseDecisionStateJson(node.state);
    setJsonText(node.state);
    if (parsed.ok) {
      onChange({ ...node, state: parsed.value });
      setError(null);
      return;
    }
    setError(parsed.error);
  };

  return (
    <InspectorField
      label="State"
      htmlFor={mode === 'text' ? 'wf-node-decision-state-text' : 'wf-node-decision-state-json'}
      description="Text or a JSON object to evaluate. {{ ... }} templates are rendered by the runtime."
    >
      <ToggleGroup
        variant="segment"
        aria-label="State format"
        value={[mode]}
        onValueChange={(value) => {
          const next = value[0];
          if (next === 'text' || next === 'json') {
            switchMode(next);
          }
        }}
      >
        <ToggleGroupItem value="text" data-testid="wf-node-decision-state-mode-text">
          Text
        </ToggleGroupItem>
        <ToggleGroupItem value="json" data-testid="wf-node-decision-state-mode-json">
          JSON
        </ToggleGroupItem>
      </ToggleGroup>
      {mode === 'text' ? (
        <Textarea
          id="wf-node-decision-state-text"
          rows={4}
          className="text-xs"
          value={textValue}
          placeholder="{{ inputs }}"
          onChange={(event) => {
            const next = event.target.value;
            setTextValue(next);
            const validation = decisionStateTextError(next);
            if (validation !== null) {
              setError(validation);
              return;
            }
            setError(null);
            onChange({ ...node, state: next });
          }}
          data-testid="wf-node-decision-state-text"
        />
      ) : (
        <Textarea
          id="wf-node-decision-state-json"
          rows={4}
          className="font-mono text-xs"
          value={jsonText}
          placeholder={'{ "text": "{{ inputs }}" }'}
          onChange={(event) => {
            const next = event.target.value;
            setJsonText(next);
            const parsed = parseDecisionStateJson(next);
            if (!parsed.ok) {
              setError(parsed.error);
              return;
            }
            setError(null);
            onChange({ ...node, state: parsed.value });
          }}
          data-testid="wf-node-decision-state-json"
        />
      )}
      {error === null ? null : (
        <FieldError className="text-[10px]" data-testid="wf-node-decision-state-error">
          {error}
        </FieldError>
      )}
    </InspectorField>
  );
}
