import type { InterruptReason, Node } from 'harnesys';
export type GraphNodeGroup = 'core' | 'llm' | 'tool' | 'control';
export interface GraphNodePorts {
  in: boolean;
  out: boolean;
}
export interface GraphNodeSpec {
  type: string;
  group: GraphNodeGroup;
  label: string;
  summary: string;
  description: string;
  inPalette: boolean;
  ports: GraphNodePorts;
  defaults: () => Node;
}
const DEFAULT_INTERRUPT_REASON: InterruptReason = 'human_review';
export const GRAPH_NODE_SPECS: GraphNodeSpec[] = [
  {
    type: 'core:start',
    group: 'core',
    label: 'Start',
    summary: 'Run enters here.',
    description:
      'Single entry of the graph. No incoming edges. The interpreter starts at this node on every run and after a handoff onto a new agent.',
    inPalette: true,
    ports: { in: false, out: true },
    defaults: () => ({ type: 'core:start' }),
  },
  {
    type: 'core:end',
    group: 'core',
    label: 'End',
    summary: 'Run stops here.',
    description:
      'Terminal node. Optional output expr is the run result. No outgoing edges. Use a default edge into End when no when-condition matched.',
    inPalette: true,
    ports: { in: true, out: false },
    defaults: () => ({ type: 'core:end' }),
  },
  {
    type: 'llm:generate',
    group: 'llm',
    label: 'Generate',
    summary: 'Model step.',
    description:
      'Calls the model with a prompt id and optional messages expr. finishReason "tool-calls" vs "stop" is what ReAct edges typically switch on. Tools: all agent tools (the default), a selected subset, or none; the names come from Capabilities → Tools.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'llm:generate',
      prompt: 'main',
      messages: '$state.messages',
    }),
  },
  {
    type: 'tool:call',
    group: 'tool',
    label: 'Tool call',
    summary: 'Execute tools.',
    description:
      'Runs tool calls from an expr (usually $output.toolCalls) in parallel or sequential, optionally pausing for a person’s approval before calls to named tools; or makes one fixed call to a tool you choose. After tools, edge back to Generate to close the ReAct loop.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'tool:call',
      calls: '$output.toolCalls',
      concurrency: 'parallel',
    }),
  },
  {
    type: 'control:assign',
    group: 'control',
    label: 'Assign',
    summary: 'Patch state.',
    description:
      'Writes keys into run state via a patch map. Values may be exprs. Use after spawn or tools when the next node needs named slots.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({ type: 'control:assign', patch: {} }),
  },
  {
    type: 'control:route',
    group: 'control',
    label: 'Route',
    summary: 'Decision routing.',
    description:
      'Asks a decision model (or any LLM with structured output) to pick one route for the input. Each route becomes a labeled output port and its edge carries when: $output.route = "key". The unlabeled port is the fallback default edge. Model "Org decision model" uses the organization System One decision model; Fallback on error takes the default edge when the route model is unavailable or fails.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'control:route',
      prompt: '',
      routes: [
        { key: 'simple', label: 'Simple' },
        { key: 'complex', label: 'Complex' },
      ],
    }),
  },
  {
    type: 'control:spawn',
    group: 'control',
    label: 'Spawn',
    summary: 'Subcontract agents.',
    description:
      'Starts child runs. calls evals to [{ agentId, input }]. Pass queued calls in state (default $state.spawns): exists($state.spawns) && length($state.spawns) > 0. Standard agents delegate with the agents_spawn tool; this node is for custom graphs that populate $state.spawns themselves. Children run in background; each reports back into the thread when it settles. The node continues immediately; its output lists denied children only.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'control:spawn',
      calls: '$state.spawns',
    }),
  },
  {
    type: 'control:handoff',
    group: 'control',
    label: 'Handoff',
    summary: 'Switch current agent.',
    description:
      'Rebinds this thread to another agent. From Tool call after agents_handoff: exists($state.handoffAgentId) && $state.handoffAgentId, agentId $state.handoffAgentId. Emits agent.handoff. Origin stays. Interpreter continues on the target graph from its start.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'control:handoff',
      agentId: '$state.handoffAgentId',
      input: '$state.messages',
    }),
  },
  {
    type: 'control:goto',
    group: 'control',
    label: 'Goto',
    summary: 'Jump to a node.',
    description:
      'Jumps to target (node id or expr). No implicit outgoing needed beyond the jump. Use for loops that are not a ReAct act→think edge.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({ type: 'control:goto', target: '' }),
  },
  {
    type: 'control:map',
    group: 'control',
    label: 'Map',
    summary: 'Fan-out over items.',
    description:
      'Evaluates items to an array, runs enter/body for each item ($item, $index), joins with barrier all. Body must end at Yield. Optional instruction template and maxTokensPerItem. Optional timeoutMs + onTimeout fail|partial.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'control:map',
      items: '$state.items',
      enter: '',
      body: [],
      concurrency: 'parallel',
      barrier: { policy: 'all' },
    }),
  },
  {
    type: 'control:yield',
    group: 'control',
    label: 'Yield',
    summary: 'End a map worker.',
    description:
      'Terminates one map worker. Optional value expr becomes that item’s result. Only valid inside a Map body.',
    inPalette: true,
    ports: { in: true, out: false },
    defaults: () => ({ type: 'control:yield' }),
  },
  {
    type: 'control:wait',
    group: 'control',
    label: 'Wait',
    summary: 'Sleep, gate or await.',
    description:
      'Parks the run as waiting. Sleep: delayMs or untilMs. Gate: resumeSchema (+ optional timeoutMs). Await: awaitKey expr with a required timeoutMs; resumes when the external signal settles, or continues with timedOut: true when the timeout expires.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'control:wait',
      delayMs: 1000,
    }),
  },
  {
    type: 'control:interrupt',
    group: 'control',
    label: 'Interrupt',
    summary: 'Pause for a human.',
    description:
      'Stops the run for HITL. reason is a known interrupt code; resumeSchema is JSON Schema for the resume payload. Outgoing edges run after resume.',
    inPalette: true,
    ports: { in: true, out: true },
    defaults: () => ({
      type: 'control:interrupt',
      reason: DEFAULT_INTERRUPT_REASON,
      resumeSchema: { type: 'object' },
    }),
  },
];
const SPECS_BY_TYPE = new Map(GRAPH_NODE_SPECS.map((spec) => [spec.type, spec]));
export function specByType(type: string): GraphNodeSpec | undefined {
  return SPECS_BY_TYPE.get(type);
}
export function paletteSpecs(): GraphNodeSpec[] {
  return GRAPH_NODE_SPECS.filter((spec) => spec.inPalette);
}
export function nextNodeId(type: string, existingIds: Iterable<string>): string {
  const colon = type.lastIndexOf(':');
  const base = colon >= 0 ? type.slice(colon + 1) : type;
  const used = new Set(existingIds);
  if (!used.has(base)) {
    return base;
  }
  let n = 2;
  while (used.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}
export const GRAPH_GROUP_LABELS: Record<GraphNodeGroup, string> = {
  core: 'Core',
  llm: 'LLM',
  tool: 'Tool',
  control: 'Control',
};
export const GRAPH_GROUP_ORDER: GraphNodeGroup[] = ['core', 'llm', 'tool', 'control'];
