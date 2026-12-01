import { describe, expect, test } from 'bun:test';
import { toModelMessages } from './ai-llm-messages.ts';

const CAPTION = '[image from file_read_image (call t1) attachments/a/pic.png]';
const history = [
  { role: 'user', content: 'look at this' },
  {
    role: 'assistant',
    content: '',
    toolCalls: [{ id: 't1', name: 'file_read_image' }],
  },
  { role: 'tool', toolCallId: 't1', name: 'file_read_image', content: '{"ok":true}' },
  {
    role: 'user',
    content: [
      { type: 'text', text: CAPTION },
      { type: 'file', mediaType: 'image/png', data: 'aGVsbG8=' },
    ],
  },
];

const PROVIDER_CLASSES = [
  'openai',
  'anthropic',
  'google',
  'minimax',
  'openai-compatible',
  'mistral',
  'xai',
  'alibaba',
  'kimi',
] as const;

describe('media insert wire shapes', () => {
  for (const driver of PROVIDER_CLASSES) {
    test(`wire shape for ${driver}`, () => {
      expect({ driver, messages: toModelMessages(history) }).toMatchSnapshot(
        `${driver} wire shape`,
      );
    });
  }
});

describe('reasoning in history', () => {
  const reasoningHistory = (): unknown[] => [
    { role: 'user', content: 'first' },
    { role: 'assistant', content: 'a1', reasoning: 'R1', toolCalls: [] },
    { role: 'tool', content: 't1' },
    { role: 'assistant', content: 'a2', reasoning: 'R2', toolCalls: [] },
    { role: 'user', content: 'second' },
    { role: 'assistant', content: 'a3', reasoning: 'R3', toolCalls: [{}] },
    { role: 'tool', content: 't2' },
    { role: 'assistant', content: 'a4', reasoning: 'R4', toolCalls: [] },
  ];
  test('every turn sends its reasoning', () => {
    const json = JSON.stringify(toModelMessages(reasoningHistory()));
    expect(json).toContain('R1');
    expect(json).toContain('R2');
    expect(json).toContain('R3');
    expect(json).toContain('R4');
  });
});
