import type { DecisionNode, WorkflowNode } from '@harnesys/contracts';
import { formatDecisionModelRef } from '../model/run-decision';

export interface InspectorFact {
  label: string;
  value: string;
  mono?: boolean;
  multiline?: boolean;
  jsonValue?: unknown;
}

const MAX_FACT_TEXT_LENGTH = 4000;

function clipFactText(value: string, maxLength = MAX_FACT_TEXT_LENGTH): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength)}\n… (${value.length - maxLength} more characters)`;
}

function decisionStateValue(node: DecisionNode): string {
  if (typeof node.state === 'string') {
    return node.state;
  }
  return JSON.stringify(node.state, null, 2);
}

function decisionQuestionsValue(node: DecisionNode): string {
  return Object.entries(node.questions)
    .map(([qid, question]) => {
      const lines = [`${qid} (${question.type}) — ${question.instructions}`];
      if (question.type === 'boolean' && question.criteria !== undefined) {
        const criteria: string[] = [];
        if (question.criteria.true !== undefined) {
          criteria.push(`true: ${question.criteria.true}`);
        }
        if (question.criteria.false !== undefined) {
          criteria.push(`false: ${question.criteria.false}`);
        }
        if (criteria.length > 0) {
          lines.push(`  ${criteria.join(' / ')}`);
        }
      } else if (question.type === 'choice') {
        for (const [key, description] of Object.entries(question.criteria)) {
          lines.push(`  ${key}: ${description}`);
        }
      } else if (question.type === 'score') {
        lines.push(
          `  ${question.criteria.map((description, index) => `${index}: ${description}`).join(', ')}`,
        );
      }
      return lines.join('\n');
    })
    .join('\n');
}

function decisionImagesValue(node: DecisionNode): string | null {
  if (node.images === undefined) {
    return null;
  }
  const lines = [`${node.images.length} ${node.images.length === 1 ? 'image' : 'images'}`];
  node.images.forEach((image, index) => {
    if (image.includes('{{')) {
      lines.push(`${index + 1}. ${clipFactText(image, 500)}`);
      return;
    }
    const comma = image.indexOf(',');
    const mime = comma > 0 ? image.slice(0, comma) : 'image';
    lines.push(`${index + 1}. ${mime}… (${image.length} chars)`);
  });
  return lines.join('\n');
}

function jsonFact(label: string, value: unknown): InspectorFact | null {
  if (value === undefined) {
    return null;
  }
  return {
    label,
    value: JSON.stringify(value, null, 2),
    mono: true,
    multiline: true,
    jsonValue: value,
  };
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

function modeFact(node: WorkflowNode): InspectorFact | null {
  if (node.type !== 'agent' || node.modeId === undefined) {
    return null;
  }
  return { label: 'Mode', value: node.modeId, mono: true };
}

function stepExecutionFacts(node: WorkflowNode): Array<InspectorFact | null> | null {
  switch (node.type) {
    case 'agent':
      return [
        { label: 'Agent', value: node.agentId, mono: true },
        modeFact(node),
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
    case 'llm':
      return [
        { label: 'Prompt', value: node.prompt, multiline: true },
        {
          label: 'Model',
          value: node.model === undefined ? 'Project default model' : node.model,
          mono: node.model !== undefined,
        },
        node.effort === undefined ? null : { label: 'Effort', value: node.effort, mono: true },
        jsonFact('Generation', node.generation),
        node.tools === undefined || node.tools.length === 0
          ? null
          : { label: 'Tools', value: node.tools.join(', '), mono: true },
        node.maxToolSteps === undefined
          ? null
          : { label: 'Max tool steps', value: String(node.maxToolSteps) },
        jsonFact('Output schema', node.outputSchema),
      ];
    case 'decision': {
      const images = decisionImagesValue(node);
      return [
        {
          label: 'Model',
          value:
            node.model === undefined
              ? 'Org decision model (default)'
              : formatDecisionModelRef(node.model),
          mono: node.model !== undefined,
        },
        {
          label: 'State',
          value: clipFactText(decisionStateValue(node)),
          mono: true,
          multiline: true,
        },
        {
          label: 'Questions',
          value: clipFactText(decisionQuestionsValue(node)),
          multiline: true,
        },
        images === null ? null : { label: 'Images', value: images, mono: true, multiline: true },
      ];
    }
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
    case 'http':
      return [
        { label: 'Method', value: node.method, mono: true },
        { label: 'URL', value: node.url, mono: true },
        jsonFact('Headers', node.headers),
        jsonFact('Query', node.query),
        jsonFact('Body', node.body),
        jsonFact('Auth', node.auth),
      ];
    case 'tool':
      return [{ label: 'Tool', value: node.name, mono: true }, jsonFact('Input', node.input)];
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
