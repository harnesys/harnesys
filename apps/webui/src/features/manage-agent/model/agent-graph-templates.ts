import type { Edge, Node } from 'harnesys';
import { defaultReactGraph, type StudioGraphDocument } from './agent-graph-document';

export interface GraphTemplate {
  id: string;
  label: string;
  description: string;
  build: () => StudioGraphDocument;
}
const TOOL_CALLS_WHEN = '$output.finishReason = "tool-calls"';
const STOP_WHEN = '$output.finishReason = "stop"';
const THINK: Node = { type: 'llm:generate', prompt: 'main', messages: '$state.messages' };
const ACT: Node = { type: 'tool:call', calls: '$output.toolCalls', concurrency: 'parallel' };
const START_TO_THINK: Edge = { from: 'start', to: 'think' };
const THINK_EDGES: Edge[] = [
  { from: 'think', to: 'act', when: TOOL_CALLS_WHEN },
  { from: 'think', to: 'end', when: STOP_WHEN },
  { from: 'think', to: 'end' },
];
function document(
  nodes: Record<string, Node>,
  edges: Edge[],
  primary = 'think',
): StudioGraphDocument {
  return { nodes, edges, primary };
}
export const GRAPH_TEMPLATES: GraphTemplate[] = [
  {
    id: 'react',
    label: 'ReAct',
    description: 'The model thinks, calls tools when needed, and answers. The default graph.',
    build: () => defaultReactGraph(),
  },
  {
    id: 'react-subagents',
    label: 'ReAct with subagents',
    description:
      'ReAct plus branches for subagents the model starts with the legacy spawn tool (agents_spawn_legacy) and for handing the thread to another agent (agents_handoff).',
    build: () =>
      document(
        {
          start: { type: 'core:start' },
          think: THINK,
          act: ACT,
          spawn: { type: 'control:spawn', calls: '$state.spawns' },
          handoff: {
            type: 'control:handoff',
            agentId: '$state.handoffAgentId',
            input: '$state.messages',
          },
          end: { type: 'core:end' },
        },
        [
          START_TO_THINK,
          ...THINK_EDGES,
          { from: 'act', to: 'spawn', when: 'exists($state.spawns) && length($state.spawns) > 0' },
          {
            from: 'act',
            to: 'handoff',
            when: 'exists($state.handoffAgentId) && $state.handoffAgentId',
          },
          { from: 'spawn', to: 'think' },
          { from: 'handoff', to: 'end' },
          { from: 'act', to: 'think' },
        ],
      ),
  },
  {
    id: 'router',
    label: 'Router',
    description:
      'A decision model sorts each request: simple ones get a direct answer, complex ones go through the ReAct loop.',
    build: () =>
      document(
        {
          start: { type: 'core:start' },
          route: {
            type: 'control:route',
            routes: [
              {
                key: 'simple',
                label: 'Simple',
                description: 'Answerable in one reply without tools.',
              },
              {
                key: 'complex',
                label: 'Complex',
                description: 'Needs tools, files, or several steps.',
              },
            ],
          },
          answer: { type: 'llm:generate', prompt: 'main', messages: '$state.messages' },
          think: THINK,
          act: ACT,
          end: { type: 'core:end' },
        },
        [
          { from: 'start', to: 'route' },
          { from: 'route', to: 'answer', when: '$output.route = "simple"' },
          { from: 'route', to: 'think', when: '$output.route = "complex"' },
          { from: 'route', to: 'end' },
          { from: 'answer', to: 'end' },
          ...THINK_EDGES,
          { from: 'act', to: 'think' },
        ],
      ),
  },
  {
    id: 'map',
    label: 'Map over items',
    description:
      'ReAct plus a fan-out: when the model queues items, a worker handles each one in parallel and the model wraps up.',
    build: () =>
      document(
        {
          start: { type: 'core:start' },
          think: THINK,
          act: ACT,
          map: {
            type: 'control:map',
            items: '$state.mapItems',
            enter: 'map_item',
            body: ['map_item', 'map_done'],
            concurrency: 'parallel',
            barrier: { policy: 'all' },
          },
          map_item: { type: 'llm:generate', prompt: 'main', messages: '$state.messages' },
          map_done: { type: 'control:yield' },
          end: { type: 'core:end' },
        },
        [
          START_TO_THINK,
          ...THINK_EDGES,
          { from: 'act', to: 'map', when: 'exists($state.mapItems)' },
          { from: 'map', to: 'think' },
          { from: 'map_item', to: 'map_done' },
          { from: 'act', to: 'think' },
        ],
      ),
  },
];
