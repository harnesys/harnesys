import { describe, expect, test } from 'bun:test';
import { highlightCode } from './markdown';

describe('highlightCode', () => {
  test('highlights known languages and returns identical output on cached calls', () => {
    const code = 'const answer: number = 42;';
    const first = highlightCode(code, 'ts');
    const second = highlightCode(code, 'ts');
    expect(first).toContain('hljs-');
    expect(second).toBe(first);
  });

  test('auto-highlights short unlabeled code snippets', () => {
    const code = 'function greet(name) { return "hello " + name; }';
    const html = highlightCode(code, undefined);
    expect(html).toContain('hljs-');
  });

  test('skips highlightAuto and HTML-escapes unlabeled blocks larger than 4000 chars', () => {
    const line = 'const x = a < b && c > "d";\n';
    const largeDump = line.repeat(Math.ceil(4_200 / line.length));
    expect(largeDump.length).toBeGreaterThan(4_000);
    const html = highlightCode(largeDump, undefined);
    expect(html).not.toContain('hljs-');
    expect(html).toContain('&lt;');
    expect(html).toContain('&amp;&amp;');
    expect(html).toContain('&quot;');
  });

  test('still highlights large blocks when an explicit known language is provided', () => {
    const line = 'const x = 1;\n';
    const largeTs = line.repeat(400);
    expect(largeTs.length).toBeGreaterThan(4_000);
    const html = highlightCode(largeTs, 'ts');
    expect(html).toContain('hljs-');
  });
});
