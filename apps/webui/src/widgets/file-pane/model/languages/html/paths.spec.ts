import { describe, expect, test } from 'bun:test';
import { findHtmlPathMatches, htmlPathCandidates } from './paths';

describe('html path links', () => {
  test('resolves root-relative assets through the nearest web app public directory', () => {
    expect(htmlPathCandidates('apps/webui/index.html', '/site.webmanifest')).toEqual([
      'apps/webui/site.webmanifest',
      'apps/webui/public/site.webmanifest',
      'apps/site.webmanifest',
      'apps/public/site.webmanifest',
      'site.webmanifest',
      'public/site.webmanifest',
    ]);
  });

  test('keeps root-relative source paths and relative links intact', () => {
    expect(htmlPathCandidates('apps/webui/index.html', '/src/main.tsx')).toContain(
      'apps/webui/src/main.tsx',
    );
    expect(htmlPathCandidates('apps/webui/src/page.html', '../styles/page.css')).toEqual([
      'apps/webui/styles/page.css',
    ]);
  });

  test('ignores external URLs, hashes and query suffixes', () => {
    expect(htmlPathCandidates('index.html', 'https://example.com/app.css')).toEqual([]);
    expect(htmlPathCandidates('index.html', '#section')).toEqual([]);
    expect(htmlPathCandidates('index.html', '/site.webmanifest?v=1#x')).toContain(
      'public/site.webmanifest',
    );
  });

  test('finds attribute ranges for src and href values', () => {
    expect(findHtmlPathMatches('<link rel="manifest" href="/site.webmanifest" />')).toEqual([
      { raw: '/site.webmanifest', startColumn: 28, endColumn: 45 },
    ]);
  });
});
