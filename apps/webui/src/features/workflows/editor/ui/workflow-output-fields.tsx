import {
  type EndNode,
  type FailNode,
  type HttpNode,
  type IssueOpNode,
  type NoteNode,
  type NotifyNode,
  WORKFLOW_HTTP_METHODS,
  WORKFLOW_ISSUE_OP_KINDS,
  type WorkflowHttpAuth,
  type WorkflowHttpMethod,
  type WorkflowHttpQuery,
  type WorkflowIssueOpKind,
  type WorkflowNotifyTarget,
} from '@harnesys/contracts';
import { JsonInspectorField, SchemaInspectorField } from './workflow-inspector-data-fields';
import { SelectInspectorField, TextInspectorField } from './workflow-inspector-fields';

export function IssueOpFields({
  node,
  onChange,
}: {
  node: IssueOpNode;
  onChange: (node: IssueOpNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SelectInspectorField
        id="wf-node-issue-op"
        label="Operation"
        value={node.operation}
        items={WORKFLOW_ISSUE_OP_KINDS.map((operation) => ({
          value: operation,
          label: operation,
        }))}
        onChange={(value) => onChange({ ...node, operation: value as WorkflowIssueOpKind })}
      />
      <JsonInspectorField
        id="wf-node-issue-input"
        label="Input"
        value={node.input}
        onChange={(value) => onChange({ ...node, input: value as Record<string, unknown> })}
      />
    </div>
  );
}

export function NotifyFields({
  node,
  onChange,
}: {
  node: NotifyNode;
  onChange: (node: NotifyNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <TextInspectorField
        id="wf-node-notify-title"
        label="Title"
        value={node.title}
        onChange={(value) => onChange({ ...node, title: value })}
      />
      <TextInspectorField
        id="wf-node-notify-text"
        label="Text"
        value={node.text}
        multiline
        rows={3}
        onChange={(value) => onChange({ ...node, text: value })}
      />
      <JsonInspectorField
        id="wf-node-notify-targets"
        label="Targets"
        value={node.targets}
        onChange={(value) => onChange({ ...node, targets: value as WorkflowNotifyTarget[] })}
      />
    </div>
  );
}

export function NoteFields({
  node,
  onChange,
}: {
  node: NoteNode;
  onChange: (node: NoteNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <TextInspectorField
        id="wf-node-note-text"
        label="Text"
        value={node.text}
        multiline
        rows={3}
        onChange={(value) => onChange({ ...node, text: value })}
      />
      <SelectInspectorField
        id="wf-node-note-level"
        label="Level"
        value={node.level}
        items={[
          { value: 'info', label: 'Info' },
          { value: 'warning', label: 'Warning' },
        ]}
        onChange={(value) => onChange({ ...node, level: value as 'info' | 'warning' })}
      />
    </div>
  );
}

export function FailFields({
  node,
  onChange,
}: {
  node: FailNode;
  onChange: (node: FailNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <TextInspectorField
        id="wf-node-fail-code"
        label="Error code"
        value={node.code}
        mono
        onChange={(value) => onChange({ ...node, code: value })}
      />
      <TextInspectorField
        id="wf-node-fail-message"
        label="Message"
        value={node.message}
        multiline
        rows={3}
        onChange={(value) => onChange({ ...node, message: value })}
      />
      <JsonInspectorField
        id="wf-node-fail-details"
        label="Details"
        value={node.details ?? {}}
        onChange={(value) => onChange({ ...node, details: value })}
      />
    </div>
  );
}

function authText(auth: WorkflowHttpAuth | undefined): string {
  if (auth === undefined) {
    return '';
  }
  if (typeof auth === 'string') {
    return auth;
  }
  return JSON.stringify(auth);
}

export function HttpGeneralFields({
  node,
  onChange,
}: {
  node: HttpNode;
  onChange: (node: HttpNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SelectInspectorField
        id="wf-node-http-method"
        label="Method"
        value={node.method}
        items={WORKFLOW_HTTP_METHODS.map((method) => ({ value: method, label: method }))}
        onChange={(value) => onChange({ ...node, method: value as WorkflowHttpMethod })}
      />
      <TextInspectorField
        id="wf-node-http-url"
        label="URL"
        value={node.url}
        mono
        placeholder="https://api.example.com/v1/items/{{ inputs.id }}"
        onChange={(value) => onChange({ ...node, url: value })}
      />
      <TextInspectorField
        id="wf-node-http-auth"
        label="Auth (Vault ref)"
        value={authText(node.auth)}
        mono
        placeholder="secret:API_TOKEN"
        description='Use "secret:NAME" for Bearer auth or { "ref": "secret:NAME", "scheme": "header", "header": "X-API-Key" }.'
        onChange={(value) => {
          const trimmed = value.trim();
          if (trimmed.length === 0) {
            const next = { ...node };
            delete next.auth;
            onChange(next);
            return;
          }
          if (trimmed.startsWith('{')) {
            try {
              onChange({ ...node, auth: JSON.parse(trimmed) as WorkflowHttpAuth });
              return;
            } catch {
              // Keep the raw text so the user can finish typing; validation reports the shape.
            }
          }
          onChange({ ...node, auth: value });
        }}
      />
    </div>
  );
}

export function HttpPayloadFields({
  node,
  onChange,
}: {
  node: HttpNode;
  onChange: (node: HttpNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <JsonInspectorField
        id="wf-node-http-headers"
        label="Headers"
        value={node.headers ?? {}}
        onChange={(value) =>
          onChange({
            ...node,
            headers: value as Record<string, string>,
          })
        }
      />
      <JsonInspectorField
        id="wf-node-http-query"
        label="Query"
        value={node.query ?? {}}
        onChange={(value) =>
          onChange({
            ...node,
            query: value as WorkflowHttpQuery,
          })
        }
      />
      <JsonInspectorField
        id="wf-node-http-body"
        label="Body"
        value={node.body ?? {}}
        onChange={(value) => onChange({ ...node, body: value })}
      />
    </div>
  );
}

export function HttpOutputFields({
  node,
  onChange,
}: {
  node: HttpNode;
  onChange: (node: HttpNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <SchemaInspectorField
        id="wf-node-http-output-schema"
        label="Output schema"
        value={node.outputSchema}
        onChange={(value) => onChange({ ...node, outputSchema: value })}
      />
    </div>
  );
}

export function EndFields({
  node,
  onChange,
}: {
  node: EndNode;
  onChange: (node: EndNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <JsonInspectorField
        id="wf-node-end-output"
        label="Output mapping"
        value={node.output ?? {}}
        description="Map output keys to expressions."
        onChange={(value) => onChange({ ...node, output: value as Record<string, unknown> })}
      />
    </div>
  );
}
