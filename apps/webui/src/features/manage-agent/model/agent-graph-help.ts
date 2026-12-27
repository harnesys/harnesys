import { GRAPH_NODE_SPECS } from './agent-graph-catalog';

export interface ExprSuggestion {
  expr: string;
  description: string;
}
const INPUT_ROOT: ExprSuggestion = {
  expr: '$input',
  description:
    'The text that started this run. Inside a Map worker it describes the current item; use $item for the item itself.',
};
const MESSAGES_ROOT: ExprSuggestion = {
  expr: '$state.messages',
  description: 'The running message history. The only valid value for a Generate node’s Messages.',
};
const RESUME_ROOT: ExprSuggestion = {
  expr: '$resume',
  description: 'The payload a human submitted to resume an Interrupt or Wait node.',
};
export const EXPR_ROOTS: ExprSuggestion[] = [
  INPUT_ROOT,
  MESSAGES_ROOT,
  {
    expr: '$output',
    description: 'Result of the node that ran just before this edge or node.',
  },
  RESUME_ROOT,
  {
    expr: '$item',
    description: 'The current item. Only available inside a Map body.',
  },
  {
    expr: '$index',
    description: 'Position of the current item. Only available inside a Map body.',
  },
];
export const EXPR_SYNTAX: ExprSuggestion[] = [
  { expr: '$state.key.nested', description: 'Read a value by path.' },
  { expr: '$state.list[0]', description: 'Index into an array.' },
  { expr: '"text"', description: 'String literal.' },
  { expr: 'a = b, a != b', description: 'Equal and not equal.' },
  { expr: 'a > b, a < b, a >= b, a <= b', description: 'Number comparison.' },
  { expr: 'a && b, a || b, !a', description: 'And, or, not.' },
  { expr: 'exists($state.key)', description: 'True when the path resolves.' },
  { expr: 'length($state.list)', description: 'Number of items or keys.' },
  {
    expr: '{$state.key}',
    description: 'Slot inside prompt or instruction text; replaced with the value.',
  },
];
const NODE_OUTPUTS: Record<string, ExprSuggestion[]> = {
  'llm:generate': [
    { expr: '$output.text', description: 'The model’s reply text.' },
    { expr: '$output.toolCalls', description: 'Tool calls the model asked for.' },
    {
      expr: '$output.finishReason',
      description:
        '"tool-calls" when the model wants tools, "stop" when it is done, "length" when cut off.',
    },
  ],
  'tool:call': [{ expr: '$output.results', description: 'Array of tool results.' }],
  'control:route': [
    { expr: '$output.route', description: 'Key of the route the decision model picked.' },
    { expr: '$output.confidence', description: 'Decision confidence from 0 to 1, when reported.' },
    {
      expr: '$output.fallback',
      description: 'True when routing failed and the default edge was taken instead.',
    },
  ],
  'control:assign': [{ expr: '$output.patched', description: 'The keys that were written.' }],
  'control:spawn': [
    { expr: '$output', description: 'Children that were denied; empty when all started.' },
  ],
  'control:handoff': [{ expr: '$output.agentId', description: 'The agent the thread moved to.' }],
  'control:map': [{ expr: '$output.results', description: 'One result per item.' }],
  'control:wait': [
    {
      expr: '$resume.timedOut',
      description: 'True when a Wait node timed out and the run paused for a person.',
    },
  ],
};
const CONTROL_STATE_KEYS: Record<string, ExprSuggestion> = {
  'control:spawn': {
    expr: '$state.spawns',
    description: 'Spawn calls queued in run state for the Spawn node.',
  },
  'control:handoff': {
    expr: '$state.handoffAgentId',
    description: 'Agent the model queued with the agents_handoff tool.',
  },
  'control:map': {
    expr: '$state.mapItems',
    description: 'Items the model queued for the fan-out.',
  },
};
export const MESSAGES_PATH = '$state.messages';
export function outputSuggestions(nodeTypes: string[]): ExprSuggestion[] {
  const seen = new Set<string>();
  const out: ExprSuggestion[] = [];
  for (const type of nodeTypes) {
    for (const item of NODE_OUTPUTS[type] ?? []) {
      if (!seen.has(item.expr)) {
        seen.add(item.expr);
        out.push(item);
      }
    }
  }
  return out;
}
export function stateSuggestions(nodeTypes: string[]): ExprSuggestion[] {
  const out: ExprSuggestion[] = [MESSAGES_ROOT];
  for (const type of nodeTypes) {
    const item = CONTROL_STATE_KEYS[type];
    if (item && !out.some((existing) => existing.expr === item.expr)) {
      out.push(item);
    }
  }
  return out;
}
export interface SuggestionContext {
  typesBefore: string[];
  typesInGraph: string[];
  inMapBody: boolean;
}
const ALWAYS_AVAILABLE: ExprSuggestion[] = [INPUT_ROOT, RESUME_ROOT];
const MAP_BODY_ONLY: ExprSuggestion[] = [
  EXPR_ROOTS[4] as ExprSuggestion,
  EXPR_ROOTS[5] as ExprSuggestion,
];
const STATE_ONLY_FIELDS: Record<string, string[]> = {
  'llm:generate': ['messages'],
  'control:spawn': ['calls'],
  'control:handoff': ['agentId'],
  'control:map': ['items'],
};
export function suggestionsForField(
  nodeType: string | undefined,
  field: string,
  context: SuggestionContext,
): ExprSuggestion[] {
  const state = stateSuggestions(context.typesInGraph);
  if (nodeType !== undefined && STATE_ONLY_FIELDS[nodeType]?.includes(field)) {
    return state;
  }
  const mapBody = context.inMapBody ? MAP_BODY_ONLY : [];
  return suggestionsFor(outputSuggestions(context.typesBefore), state, ALWAYS_AVAILABLE, mapBody);
}
function suggestionsFor(...groups: ExprSuggestion[][]): ExprSuggestion[] {
  const seen = new Set<string>();
  const out: ExprSuggestion[] = [];
  for (const group of groups) {
    for (const item of group) {
      if (!seen.has(item.expr)) {
        seen.add(item.expr);
        out.push(item);
      }
    }
  }
  return out;
}
export const FIELD_HELP: Record<string, Record<string, string>> = {
  'core:end': {
    output: 'The result of the run. Empty returns the last entry of the message history.',
  },
  'llm:generate': {
    prompt:
      'Id of the prompt to use. Studio has one prompt per agent: main is the system prompt from the Identity tab.',
    messages:
      'Where the model reads the conversation. Must be a $state path; $state.messages is the running history.',
    tools:
      'All agent tools sends every tool the agent has. Selected sends only the checked names. None sends no tools from this node. The list comes from Capabilities → Tools; a name the agent does not have is dropped when the run starts.',
    model: 'Model for this node. Empty uses the agent default.',
  },
  'tool:call': {
    mode: 'Calls from the model runs the calls the previous Generate node asked for. Fixed tool call runs one tool with the arguments you write here.',
    calls:
      'The tool calls to run. $output.toolCalls takes the calls the previous Generate node asked for.',
    concurrency: 'Parallel runs every call at once; sequential runs them one after another.',
    approve:
      'Pauses the run before each call to a listed tool until a person approves it. Calls to other tools run first without approval.',
    'approve.tools': 'Calls to these tools wait for approval. Pick from the agent’s tools.',
    'approve.reason': 'Shown to the person who approves as the question they answer.',
    name: 'The tool to call. Pick from the agent’s tools.',
    args: 'Arguments for the call. A value that starts with $ is an expression. Otherwise valid JSON is sent as written (123 is a number, true is a boolean, "text" is a string); anything else is sent as plain text.',
  },
  'control:assign': {
    patch: 'Keys to write into the run state, as JSON. Values may be expressions.',
  },
  'control:route': {
    prompt:
      'Extra guidance for the decision model. Plain text; {$state.key} slots are filled from the state. Empty uses a generic "pick the best route" instruction.',
    routes:
      'The options the decision model chooses from. Each route gets its own output port to connect.',
    'route.key': 'Stable id used in the edge condition.',
    'route.label': 'Name shown to the decision model.',
    'route.description': 'Tells the decision model when to pick this route.',
    minConfidence: 'Calibrated threshold for decision models; chat models are accepted as-is.',
    onError:
      'When on, an unavailable or failing route model skips routing and takes the node’s default edge instead of failing the run. Off fails the run.',
  },
  'control:spawn': {
    calls:
      'The subagents to start: an array of { agentId, input }. $state.spawns is the state key the node reads when populated; standard agents delegate with the agents_spawn tool instead.',
  },
  'control:handoff': {
    agentId:
      'The agent this thread switches to. $state.handoffAgentId holds what the model queued with the agents_handoff tool.',
    input: 'What the next agent receives. An expression or literal JSON.',
  },
  'control:goto': {
    target: 'Id of the node to jump to, or an expression that returns one.',
  },
  'control:map': {
    items:
      'The array to fan out over. $state.mapItems holds what the model queued for the fan-out.',
    enter: 'The first body node every worker starts at.',
    body: 'Node ids that run once per item, as a JSON array. The body must end at a Yield node.',
    instruction: 'Text every worker sees besides its item. $item and $index are replaced per item.',
    maxTokensPerItem: 'Cuts each worker result after roughly this many tokens.',
    timeoutMs: 'Stops the fan-out after this many milliseconds.',
    onTimeout: 'fail aborts the run; partial keeps the items that finished.',
    concurrency: 'Parallel runs all workers at once; sequential runs them one after another.',
  },
  'control:yield': {
    value: 'The result for this item. Empty uses the worker’s last reply.',
  },
  'control:wait': {
    delayMs: 'Sleep for this many milliseconds.',
    untilMs: 'Sleep until this timestamp in milliseconds since epoch. An expression.',
    awaitKey:
      'Expression that evaluates to the key of the signal to wait for. Requires Timeout ms; when the timeout passes, On timeout decides what happens.',
    timeoutMs: 'Stop waiting after this many milliseconds.',
    resumeSchema: 'Shape of the payload a human submits to resume.',
  },
  'control:interrupt': {
    reason: 'Why the run pauses. Shown to the person who resumes it.',
    resumeSchema: 'Shape of the payload a human submits to resume.',
  },
};
export const EDGE_WHEN_HELP =
  'Checked when the run leaves the node. Edges are tried in order and the first true condition wins; an edge without a condition always matches and must come last.';
export function fieldHelp(nodeType: string, field: string): string | undefined {
  return FIELD_HELP[nodeType]?.[field];
}
export interface GuideSection {
  id: string;
  title: string;
  paragraphs: string[];
}
export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'flow',
    title: 'How a run flows',
    paragraphs: [
      'Every run starts at Start and follows edges until it reaches End. Each node does one thing and hands its result to whatever comes next.',
      'Edges leaving a node are tried in order. The first edge whose condition is true runs. An edge without a condition always matches, so it is the fallback and must come last.',
      'A condition that cannot be evaluated, for example because a path is missing, counts as false and that edge is skipped.',
    ],
  },
  {
    id: 'react',
    title: 'The ReAct loop',
    paragraphs: [
      'Think is a Generate node: it asks the model. When the model asks for tools, the edge with $output.finishReason = "tool-calls" leads to the Tool call node, which runs them and returns to Think.',
      'When the model replies without tool calls, the edge with $output.finishReason = "stop" leads to End. The unconditional edge to End is the fallback for any other outcome.',
    ],
  },
  {
    id: 'models',
    title: 'Models',
    paragraphs: [
      'Every Generate and Route node has its own model. The Generate node marked Default supplies the model for the chat composer and other features that do not run the graph.',
      'Blank model fields use the organization default model, which the server fills in when you save. A node never inherits settings from another node.',
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    paragraphs: [
      'The tools a node can use come from Capabilities → Tools. A Generate node sends all of them (the default), a selected subset, or none. The inspector lists the agent’s tools and marks the ones the agent cannot call.',
      'A Generate node whose tool set differs from the agent’s full set changes the system prompt, so a step on that node resets the provider prompt cache. Keep the default when the node does not need a narrower set.',
      'A Tool call node runs the calls the model asked for, or makes one fixed call. Ask before running pauses the run before each call to a listed tool until a person approves it.',
    ],
  },
  {
    id: 'canvas',
    title: 'Canvas controls',
    paragraphs: [
      'Add node: drag a palette item onto the canvas to place it where you drop it, or click it to add it and arrange the whole graph. New nodes are connected automatically.',
      'Drag from a node’s dot to another node to draw an edge. Select an edge to edit its condition. Press Delete to remove a selection.',
      'The toolbar on top has zoom, Auto (arranges the graph) and TB / LR (top-to-bottom or left-to-right layout). The inspector on the right edits the selected node or edge.',
    ],
  },
  {
    id: 'issues',
    title: 'Issues',
    paragraphs: [
      'Errors mark graphs that will not run, such as a condition with a syntax mistake or a node with no outgoing edge. Fix them before saving.',
      'Warnings mark graphs that run but may not do what you expect, such as a node no edge can reach.',
    ],
  },
];
export function guideNodeSections(): GuideSection[] {
  return GRAPH_NODE_SPECS.map((spec) => ({
    id: spec.type,
    title: `${spec.label} (${spec.type})`,
    paragraphs: [spec.summary, spec.description],
  }));
}
