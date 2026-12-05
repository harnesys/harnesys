export const AGENT_MODEL_INPUT = {
  type: 'object',
  description:
    'Optional model ref (provider, model, effort, generation). Seeds missing llm/route nodes; omitted uses the project default; explicit node models win.',
  properties: {
    provider: { type: 'string', description: 'Provider name configured in this project' },
    model: { type: 'string', description: 'Model name for that provider' },
    effort: { type: 'string', description: 'Optional reasoning effort label' },
    generation: { type: 'object', description: 'Optional generation settings' },
  },
  required: ['provider', 'model'],
};
