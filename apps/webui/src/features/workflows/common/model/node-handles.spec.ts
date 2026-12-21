import { describe, expect, test } from 'bun:test';
import type { WorkflowEdge, WorkflowNode } from '@harnesys/contracts';
import {
  isErrorWorkflowHandle,
  workflowEdgeLabel,
  workflowHandleTone,
  workflowNodeHandleIds,
  workflowNodeHandles,
  workflowNodeHasHandle,
} from './node-handles';

const START: WorkflowNode = { id: 'start', type: 'start' };
const END: WorkflowNode = { id: 'end', type: 'end' };
const AGENT: WorkflowNode = {
  id: 'agent',
  type: 'agent',
  prompt: 'do it',
  agentId: '11111111-1111-4111-8111-111111111111',
};
const BRANCH: WorkflowNode = {
  id: 'branch',
  type: 'branch',
  cases: [
    { id: 'yes', when: 'true', label: 'Yes' },
    { id: 'no', when: 'false' },
  ],
};
const PARALLEL: WorkflowNode = {
  id: 'par',
  type: 'parallel',
  errorMode: 'fail-fast',
  branches: [
    { id: 'a', graph: { nodes: [START, END], edges: [] } },
    { id: 'b', label: 'B', graph: { nodes: [START, END], edges: [] } },
  ],
};
const FOREACH: WorkflowNode = {
  id: 'each',
  type: 'foreach',
  items: 'inputs.files',
  body: { nodes: [START, END], edges: [] },
  maxItems: 10,
  errorMode: 'fail-fast',
  streaming: false,
};
const LOOP: WorkflowNode = {
  id: 'loop',
  type: 'loop',
  body: { nodes: [START, END], edges: [] },
  until: 'state.done',
  maxIterations: 3,
  errorMode: 'fail-fast',
};
const SCRIPT: WorkflowNode = {
  id: 'script',
  type: 'script',
  command: 'echo hi',
  shell: 'bash',
  timeoutS: 30,
};
const DECISION: WorkflowNode = {
  id: 'decision',
  type: 'decision',
  state: { text: '{{ inputs }}' },
  questions: {
    classification: {
      type: 'choice',
      instructions: 'Classify the input',
      criteria: { a: 'Option A', b: 'Option B' },
    },
  },
};

describe('workflow node handles', () => {
  test('matches the contract handle mapping for every node kind', () => {
    expect(workflowNodeHandleIds(START)).toEqual(['out']);
    expect(workflowNodeHandleIds(END)).toEqual([]);
    expect(workflowNodeHandleIds(AGENT)).toEqual(['out', 'error']);
    expect(workflowNodeHandleIds(DECISION)).toEqual(['out', 'error']);
    expect(workflowNodeHandleIds(SCRIPT)).toEqual(['out', 'error']);
    expect(workflowNodeHandleIds(PARALLEL)).toEqual(['done', 'error']);
    expect(workflowNodeHandleIds(FOREACH)).toEqual(['done', 'empty', 'error']);
    expect(workflowNodeHandleIds(LOOP)).toEqual(['done', 'exhausted', 'error']);
  });

  test('branch exposes case:<id> handles plus default with labels', () => {
    const handles = workflowNodeHandles(BRANCH);
    expect(handles.map((entry) => entry.id)).toEqual(['case:yes', 'case:no', 'default']);
    expect(handles.map((entry) => entry.label)).toEqual(['Yes', 'no', 'default']);
    expect(handles.every((entry) => entry.kind === 'branch' && entry.tone === 'branch')).toBe(true);
  });

  test('single-port start and error port labels', () => {
    expect(workflowNodeHandles(START)).toEqual([
      { id: 'out', label: 'out', kind: 'out', tone: 'default' },
    ]);
    expect(workflowNodeHandles(FOREACH).map((entry) => entry.label)).toEqual([
      'done',
      'empty',
      'error',
    ]);
  });

  test('handle queries and tones', () => {
    expect(workflowNodeHasHandle(BRANCH, 'case:yes')).toBe(true);
    expect(workflowNodeHasHandle(BRANCH, 'case:maybe')).toBe(false);
    expect(workflowHandleTone(AGENT, 'error')).toBe('error');
    expect(workflowHandleTone(BRANCH, 'default')).toBe('branch');
    expect(workflowHandleTone(AGENT, 'out')).toBe('default');
    expect(workflowHandleTone(undefined, 'case:yes')).toBe('branch');
    expect(isErrorWorkflowHandle('error')).toBe(true);
    expect(isErrorWorkflowHandle('out')).toBe(false);
  });

  test('edge label prefers explicit label, else source handle label', () => {
    const edge: WorkflowEdge = {
      id: 'e1',
      from: 'branch',
      fromHandle: 'case:no',
      to: 'end',
    };
    expect(workflowEdgeLabel(edge, BRANCH)).toBe('no');
    expect(workflowEdgeLabel({ ...edge, label: 'Fallback' }, BRANCH)).toBe('Fallback');
    expect(workflowEdgeLabel(edge)).toBe('no');
    expect(workflowEdgeLabel({ ...edge, fromHandle: 'case:later' })).toBe('later');
  });
});
