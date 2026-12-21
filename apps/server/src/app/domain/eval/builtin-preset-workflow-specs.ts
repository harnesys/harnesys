export const VALID_SPEC = {
  schemaVersion: 1,
  meta: { name: 'Greeting note' },
  inputs: {
    type: 'object',
    properties: { name: { type: 'string' } },
    required: ['name'],
    additionalProperties: false,
  },
  outputs: {},
  phases: [],
  graph: {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'note', type: 'note', text: 'Hello {{ inputs.name }}' },
      { id: 'done', type: 'end' },
    ],
    edges: [
      { id: 'e1', from: 'start', fromHandle: 'out', to: 'note' },
      { id: 'e2', from: 'note', fromHandle: 'out', to: 'done' },
    ],
  },
};

export const INVALID_SPEC = {
  schemaVersion: 1,
  meta: { name: 'Two starts' },
  inputs: {},
  outputs: {},
  phases: [],
  graph: {
    nodes: [
      { id: 'start_a', type: 'start' },
      { id: 'start_b', type: 'start' },
      { id: 'done', type: 'end' },
    ],
    edges: [],
  },
};

export const DECISION_BOX_MISSING_IMAGE_SPEC = {
  schemaVersion: 1,
  meta: { name: 'Box without image' },
  inputs: {},
  outputs: {},
  phases: [],
  graph: {
    nodes: [
      { id: 'start', type: 'start' },
      {
        id: 'locate',
        type: 'decision',
        state: 'Find the defect in the screenshot',
        questions: {
          location: { type: 'box', instructions: 'Where is the defect?' },
        },
      },
      { id: 'done', type: 'end' },
    ],
    edges: [
      { id: 'e1', from: 'start', fromHandle: 'out', to: 'locate' },
      { id: 'e2', from: 'locate', fromHandle: 'out', to: 'done' },
    ],
  },
};
