import type { WorkflowNode } from '@harnesys/contracts';

export interface InspectorFact {
  label: string;
  value: string;
  mono?: boolean;
  multiline?: boolean;
}

function jsonFact(label: string, value: unknown): InspectorFact | null {
  if (value === undefined) {
    return null;
  }
  return { label, value: JSON.stringify(value, null, 2), mono: true, multiline: true };
}

function compactFacts(facts: Array<InspectorFact | null>): InspectorFact[] {
  return facts.filter((fact): fact is InspectorFact => fact !== null);
}

function baseFacts(node: WorkflowNode): Array<InspectorFact | null> {
  return [
    { label: 'Node', value: `${node.type}:${node.id}`, mono: true },
    node.label === undefined ? null : { label: 'Label', value: node.label },
    node.phase === undefined ? null : { label: 'Phase', value: node.phase, mono: true },
    node.timeoutMs === undefined ? null : { label: 'Timeout', value: `${node.timeoutMs} ms` },
    node.onError === undefined ? null : { label: 'On error', value: node.onError },
    node.retry === undefined ? null : jsonFact('Retry policy', node.retry),
  ];
}

function stepExecutionFacts(node: WorkflowNode): Array<InspectorFact | null> | null {
  switch (node.type) {
    case 'agent':
      return [
        { label: 'Agent', value: node.agentId, mono: true },
        { label: 'Prompt', value: node.prompt, multiline: true },
        node.model === undefined ? null : { label: 'Model', value: node.model, mono: true },
        node.effort === undefined ? null : { label: 'Effort', value: node.effort, mono: true },
        node.tools === undefined
          ? null
          : { label: 'Tools', value: node.tools.join(', '), mono: true },
        jsonFact('Output schema', node.outputSchema),
        jsonFact('Budget', node.budget),
        jsonFact('Workspace', node.workspace),
        node.stallMs === undefined ? null : { label: 'Stall window', value: `${node.stallMs} ms` },
      ];
    case 'script':
      return [
        { label: 'Command', value: node.command, mono: true, multiline: true },
        node.args === undefined ? null : { label: 'Args', value: node.args.join(' '), mono: true },
        { label: 'Shell', value: node.shell, mono: true },
        node.cwd === undefined ? null : { label: 'CWD', value: node.cwd, mono: true },
        { label: 'Timeout', value: `${node.timeoutS}s` },
        jsonFact('Input schema', node.inputSchema),
        jsonFact('Output schema', node.outputSchema),
      ];
    case 'human':
      return [
        { label: 'Kind', value: node.kind },
        { label: 'Title', value: node.title },
        node.prompt === undefined ? null : { label: 'Prompt', value: node.prompt, multiline: true },
        node.options === undefined ? null : { label: 'Options', value: node.options.join(', ') },
        jsonFact('Schema', node.schema),
        { label: 'On timeout', value: node.onTimeout },
      ];
    case 'wait':
      return [jsonFact('Wait for', node.waitFor)];
    default:
      return null;
  }
}

function containerFacts(node: WorkflowNode): Array<InspectorFact | null> | null {
  switch (node.type) {
    case 'branch':
      return [
        {
          label: 'Cases',
          value: node.cases.map((entry) => `${entry.label ?? entry.id}: ${entry.when}`).join('\n'),
          mono: true,
          multiline: true,
        },
        node.default === undefined
          ? null
          : { label: 'Default', value: node.default.label ?? 'default' },
      ];
    case 'foreach':
      return [
        { label: 'Items', value: node.items, mono: true },
        node.itemKey === undefined ? null : { label: 'Item key', value: node.itemKey },
        node.concurrency === undefined
          ? null
          : { label: 'Concurrency', value: String(node.concurrency) },
        { label: 'Max items', value: String(node.maxItems) },
        { label: 'Error mode', value: node.errorMode },
        { label: 'Streaming', value: node.streaming ? 'yes' : 'no' },
        jsonFact('Workspace', node.workspace),
      ];
    case 'loop':
      return [
        node.until === undefined ? null : { label: 'Until', value: node.until, mono: true },
        node.while === undefined ? null : { label: 'While', value: node.while, mono: true },
        { label: 'Max iterations', value: String(node.maxIterations) },
        { label: 'Error mode', value: node.errorMode },
      ];
    case 'parallel':
      return [
        {
          label: 'Branches',
          value: node.branches.map((branch) => branch.label ?? branch.id).join(', '),
        },
        { label: 'Error mode', value: node.errorMode },
      ];
    case 'subflow':
      return [
        { label: 'Workflow', value: node.workflowId, mono: true },
        node.versionId === undefined
          ? null
          : { label: 'Version', value: node.versionId, mono: true },
      ];
    default:
      return null;
  }
}

function dataFacts(node: WorkflowNode): Array<InspectorFact | null> | null {
  switch (node.type) {
    case 'transform':
      return [
        { label: 'Code', value: node.code, mono: true, multiline: true },
        node.when === undefined ? null : { label: 'When', value: node.when, mono: true },
        jsonFact('Limits', node.limits),
      ];
    case 'issueOp':
      return [
        { label: 'Operation', value: node.operation, mono: true },
        jsonFact('Input', node.input),
      ];
    case 'notify':
      return [
        { label: 'Title', value: node.title },
        { label: 'Text', value: node.text, multiline: true },
      ];
    case 'note':
      return [
        { label: 'Level', value: node.level },
        { label: 'Text', value: node.text, multiline: true },
      ];
    case 'fail':
      return [
        { label: 'Code', value: node.code, mono: true },
        { label: 'Message', value: node.message },
      ];
    default:
      return null;
  }
}

export function nodeDefinitionFacts(node: WorkflowNode): InspectorFact[] {
  const specific = stepExecutionFacts(node) ?? containerFacts(node) ?? dataFacts(node) ?? [];
  return compactFacts([...baseFacts(node), ...specific]);
}

/** Only render an anchor when the storage reference is URL-like. */
export function artifactHref(storageRef: string): string | null {
  if (/^https?:\/\//i.test(storageRef) || storageRef.startsWith('/api/')) {
    return storageRef;
  }
  return null;
}
