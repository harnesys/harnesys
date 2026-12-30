import { describe, expect, test } from 'bun:test';
import { authorLabel, highlightThreadText, threadSearchTerms } from './highlight';

describe('thread search highlighting', () => {
  test('splits text into matched and plain segments case-insensitively', () => {
    const segments = highlightThreadText('The Invoice was sent', 'invoice sent');
    expect(segments).toEqual([
      { text: 'The ', match: false },
      { text: 'Invoice', match: true },
      { text: ' was ', match: false },
      { text: 'sent', match: true },
    ]);
  });

  test('handles cyrillic terms and punctuation-only queries', () => {
    expect(threadSearchTerms('  Привет, мир!  ')).toEqual(['привет', 'мир']);
    expect(highlightThreadText('Привет мир', 'привет')).toEqual([
      { text: 'Привет', match: true },
      { text: ' мир', match: false },
    ]);
    expect(highlightThreadText('text', '...')).toEqual([{ text: 'text', match: false }]);
  });

  test('labels authors with sensible fallbacks', () => {
    expect(authorLabel({ role: 'user', author: 'Ann' })).toBe('Ann');
    expect(authorLabel({ role: 'user' })).toBe('You');
    expect(authorLabel({ role: 'assistant' })).toBe('Agent');
  });
});
