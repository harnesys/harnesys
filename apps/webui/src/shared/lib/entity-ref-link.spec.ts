import { describe, expect, test } from 'bun:test';
import { entityHref, entityMarkdownLink, parseEntityHref } from './entity-ref-link';

describe('entity links', () => {
  test('round-trips kind and id', () => {
    const href = entityHref('board', 'a2b13fa9-0950-4821-a25c-ab8ca32b8802');
    expect(href).toBe('entity:board:a2b13fa9-0950-4821-a25c-ab8ca32b8802');
    expect(parseEntityHref(href)).toEqual({
      kind: 'board',
      id: 'a2b13fa9-0950-4821-a25c-ab8ca32b8802',
    });
  });

  test('keeps colons inside the id', () => {
    expect(parseEntityHref('entity:agent:provider:model-1')).toEqual({
      kind: 'agent',
      id: 'provider:model-1',
    });
  });

  test('rejects foreign and malformed hrefs', () => {
    expect(parseEntityHref(undefined)).toBeNull();
    expect(parseEntityHref('mention:ada')).toBeNull();
    expect(parseEntityHref('https://example.com')).toBeNull();
    expect(parseEntityHref('entity:')).toBeNull();
    expect(parseEntityHref('entity:nope:id')).toBeNull();
    expect(parseEntityHref('entity:board:')).toBeNull();
  });

  test('markdown link escapes brackets in the label', () => {
    expect(entityMarkdownLink('thread', 'Fix [BUG] login', 'thr-1')).toBe(
      '[Fix \\[BUG\\] login](entity:thread:thr-1)',
    );
  });
});
