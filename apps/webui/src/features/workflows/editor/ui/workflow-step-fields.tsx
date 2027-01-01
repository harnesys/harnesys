import type { HumanNode, ScriptNode, TransformNode, WaitNode } from '@harnesys/contracts';
import { useOrgId } from '@/shared/config/location';
import { monacoLanguageForShell } from '../model/workflow-code-language';
import { CodeInspectorField } from './workflow-code-field';
import { JsonInspectorField, SchemaInspectorField } from './workflow-inspector-data-fields';
import {
  ExpressionInspectorField,
  ListTextInspectorField,
  NumberInspectorField,
  SelectInspectorField,
  SwitchInspectorField,
  TextInspectorField,
} from './workflow-inspector-fields';
import { ScriptEnvField } from './workflow-script-env-field';
import { WorkspaceInspectorField } from './workflow-workspace-field';

export function ScriptGeneralFields({
  node,
  onChange,
}: {
  node: ScriptNode;
  onChange: (node: ScriptNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <CodeInspectorField
        id="wf-node-script-command"
        label="Command"
        value={node.command}
        language={monacoLanguageForShell(node.shell)}
        path={`inmemory://workflow/${encodeURIComponent(node.id)}/command.sh`}
        height={120}
        onChange={(value) => onChange({ ...node, command: value })}
      />
      <ListTextInspectorField
        id="wf-node-script-args"
        label="Arguments"
        value={node.args ?? []}
        placeholder="--flag, value"
        mono
        onChange={(value) => onChange({ ...node, ...(value.length === 0 ? {} : { args: value }) })}
      />
      <div className="grid grid-cols-2 gap-2">
        <SelectInspectorField
          id="wf-node-script-shell"
          label="Shell"
          value={node.shell}
          items={[
            { value: 'bash', label: 'bash' },
            { value: 'zsh', label: 'zsh' },
            { value: 'sh', label: 'sh' },
            { value: 'powershell', label: 'powershell' },
          ]}
          onChange={(value) =>
            onChange({ ...node, shell: value as 'bash' | 'zsh' | 'sh' | 'powershell' })
          }
        />
        <NumberInspectorField
          id="wf-node-script-timeout"
          label="Timeout (s)"
          value={node.timeoutS}
          min={1}
          max={3600}
          onChange={(value) => onChange({ ...node, timeoutS: value ?? 60 })}
        />
      </div>
      <TextInspectorField
        id="wf-node-script-cwd"
        label="Working directory"
        value={node.cwd ?? ''}
        mono
        placeholder="relative or absolute path"
        onChange={(value) => onChange({ ...node, cwd: value.length === 0 ? undefined : value })}
      />
    </div>
  );
}

export function ScriptEnvironmentFields({
  node,
  onChange,
}: {
  node: ScriptNode;
  onChange: (node: ScriptNode) => void;
}) {
  const orgId = useOrgId() ?? '';
  return (
    <div className="flex flex-col gap-2.5">
      <ScriptEnvField
        value={node.env ?? {}}
        orgId={orgId}
        onChange={(value) =>
          onChange({ ...node, env: Object.keys(value).length === 0 ? undefined : value })
        }
      />
      <WorkspaceInspectorField
        value={node.workspace}
        onChange={(value) => onChange({ ...node, workspace: value })}
      />
    </div>
  );
}

export function ScriptDataFields({
  node,
  onChange,
}: {
  node: ScriptNode;
  onChange: (node: ScriptNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SchemaInspectorField
        id="wf-node-script-input-schema"
        label="Input schema"
        value={node.inputSchema}
        onChange={(value) => onChange({ ...node, inputSchema: value })}
      />
      <SchemaInspectorField
        id="wf-node-script-output-schema"
        label="Output schema"
        value={node.outputSchema}
        onChange={(value) => onChange({ ...node, outputSchema: value })}
      />
      <SwitchInspectorField
        label="Verdict gate"
        checked={node.verdict === true}
        onCheckedChange={(checked) => onChange({ ...node, verdict: checked ? true : undefined })}
        description="Use exit status as a gate verdict (board scripts)."
      />
    </div>
  );
}

export function TransformGeneralFields({
  node,
  variables,
  onChange,
}: {
  node: TransformNode;
  variables: readonly string[];
  onChange: (node: TransformNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <CodeInspectorField
        id="wf-node-transform-code"
        label="Code"
        value={node.code}
        language="javascript"
        path={`inmemory://workflow/${encodeURIComponent(node.id)}/transform.js`}
        height={180}
        onChange={(value) => onChange({ ...node, code: value })}
      />
      <ExpressionInspectorField
        id="wf-node-transform-when"
        label="Run when"
        value={node.when ?? ''}
        variables={variables}
        placeholder="optional condition"
        onChange={(value) => onChange({ ...node, when: value.length === 0 ? undefined : value })}
      />
      <NumberInspectorField
        id="wf-node-transform-seed"
        label="Seed"
        value={node.seed}
        onChange={(value) => onChange({ ...node, seed: value })}
      />
    </div>
  );
}

export function TransformDataFields({
  node,
  onChange,
}: {
  node: TransformNode;
  onChange: (node: TransformNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SchemaInspectorField
        id="wf-node-transform-input-schema"
        label="Input schema"
        value={node.inputSchema}
        onChange={(value) => onChange({ ...node, inputSchema: value })}
      />
      <SchemaInspectorField
        id="wf-node-transform-output-schema"
        label="Output schema"
        value={node.outputSchema}
        onChange={(value) => onChange({ ...node, outputSchema: value })}
      />
    </div>
  );
}

export function HumanFields({
  node,
  variables,
  onChange,
}: {
  node: HumanNode;
  variables: readonly string[];
  onChange: (node: HumanNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SelectInspectorField
        id="wf-node-human-kind"
        label="Kind"
        value={node.kind}
        items={[
          { value: 'approval', label: 'Approval' },
          { value: 'form', label: 'Form' },
          { value: 'question', label: 'Question' },
        ]}
        onChange={(value) => onChange({ ...node, kind: value as 'approval' | 'form' | 'question' })}
      />
      <TextInspectorField
        id="wf-node-human-title"
        label="Title"
        value={node.title}
        onChange={(value) => onChange({ ...node, title: value })}
      />
      <ExpressionInspectorField
        id="wf-node-human-prompt"
        label="Prompt"
        value={node.prompt ?? ''}
        multiline
        rows={3}
        variables={variables}
        onChange={(value) => onChange({ ...node, prompt: value.length === 0 ? undefined : value })}
      />
      {node.kind === 'form' ? (
        <SchemaInspectorField
          id="wf-node-human-schema"
          label="Form schema"
          value={node.schema}
          onChange={(value) => onChange({ ...node, schema: value })}
        />
      ) : null}
      {node.kind === 'question' ? (
        <ListTextInspectorField
          id="wf-node-human-options"
          label="Options"
          value={node.options ?? []}
          placeholder="Approve, Reject"
          onChange={(value) =>
            onChange({ ...node, options: value.length === 0 ? undefined : value })
          }
        />
      ) : null}
      <SwitchInspectorField
        label="Allow attachments"
        checked={node.allowAttachments}
        onCheckedChange={(checked) => onChange({ ...node, allowAttachments: checked })}
      />
      <SelectInspectorField
        id="wf-node-human-timeout-action"
        label="On timeout"
        value={node.onTimeout}
        items={[
          { value: 'fail', label: 'Fail step' },
          { value: 'cancel', label: 'Cancel run' },
        ]}
        onChange={(value) => onChange({ ...node, onTimeout: value as 'fail' | 'cancel' })}
      />
    </div>
  );
}

export function WaitFields({
  node,
  variables,
  onChange,
}: {
  node: WaitNode;
  variables: readonly string[];
  onChange: (node: WaitNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SelectInspectorField
        id="wf-node-wait-kind"
        label="Wait for"
        value={node.waitFor.kind}
        items={[
          { value: 'timer', label: 'Timer' },
          { value: 'event', label: 'Platform event' },
        ]}
        onChange={(value) =>
          onChange({
            ...node,
            waitFor:
              value === 'event'
                ? { kind: 'event', eventName: 'platform:workflows:run-settled' }
                : { kind: 'timer', durationMs: 60_000 },
          })
        }
      />
      {node.waitFor.kind === 'timer' ? (
        <NumberInspectorField
          id="wf-node-wait-duration"
          label="Duration (ms)"
          value={node.waitFor.durationMs}
          min={1}
          step={1000}
          onChange={(value) =>
            onChange({
              ...node,
              waitFor: { kind: 'timer', durationMs: Math.max(1, value ?? 60_000) },
            })
          }
        />
      ) : (
        <>
          <ExpressionInspectorField
            id="wf-node-wait-event"
            label="Event name"
            value={node.waitFor.eventName}
            variables={variables}
            onChange={(value) =>
              onChange({
                ...node,
                waitFor: {
                  kind: 'event',
                  eventName: value,
                  ...(node.waitFor.kind === 'event' && node.waitFor.filter !== undefined
                    ? { filter: node.waitFor.filter }
                    : {}),
                },
              })
            }
          />
          {node.waitFor.kind === 'event' ? (
            <JsonInspectorField
              id="wf-node-wait-filter"
              label="Event filter"
              value={node.waitFor.filter ?? {}}
              onChange={(value) =>
                onChange({
                  ...node,
                  waitFor: {
                    kind: 'event',
                    eventName: node.waitFor.kind === 'event' ? node.waitFor.eventName : '',
                    filter: value as Record<string, unknown>,
                  },
                })
              }
            />
          ) : null}
        </>
      )}
    </div>
  );
}
