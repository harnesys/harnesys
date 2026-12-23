import {
  type EndNode,
  type FailNode,
  type IssueOpNode,
  type NoteNode,
  type NotifyNode,
  WORKFLOW_ISSUE_OP_KINDS,
  type WorkflowIssueOpKind,
  type WorkflowNotifyTarget,
} from '@harnesys/contracts';
import { JsonInspectorField } from './workflow-inspector-data-fields';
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
