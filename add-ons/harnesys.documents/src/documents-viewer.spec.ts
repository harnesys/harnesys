import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAddonManifest } from '@harnesys/sdk';
import { createFakeHost } from '@harnesys/sdk/testing';
import { addon } from './index.ts';
import { sanitizeDocxHtml, sanitizeHref, sanitizeImageSrc } from './viewer/sanitize-html.ts';

const ADDON_ROOT = join(import.meta.dir, '..');
const MANIFEST_JSON = JSON.parse(readFileSync(join(ADDON_ROOT, 'addon.json'), 'utf8'));

describe('DOCX viewer HTML sanitizer (HIGH-13)', () => {
  test('strips script tags, event handlers, dangerous tags, and unsafe URL schemes', () => {
    const hostile = [
      '<h1>Report</h1>',
      '<script>alert("xss")</script>',
      '<p onclick="alert(1)" onmouseover="steal()">Safe text</p>',
      '<img src="x" onerror="alert(2)" alt="bad" />',
      '<a href="javascript:alert(3)">Click me</a>',
      '<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;:alert(4)">Entity JS</a>',
      '<a href="java&#x09;script:alert(5)">Tab JS</a>',
      '<a href="vbscript:msgbox(1)">VB</a>',
      '<a href="data:text/html,<script>alert(6)</script>">Data Link</a>',
      '<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+" alt="svg" />',
      '<iframe src="https://evil.example" srcdoc="<script>alert(7)</script>"></iframe>',
      '<svg onload="alert(8)"><circle /></svg>',
      '<style>body { background: url(javascript:alert(9)); }</style>',
      '<form action="https://evil.example"><input name="x" /></form>',
      '<!-- secret comment -->',
    ].join('');

    const sanitized = sanitizeDocxHtml(hostile);
    expect(sanitized).toContain('<h1>Report</h1>');
    expect(sanitized).toContain('<p>Safe text</p>');
    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('alert(');
    expect(sanitized).not.toContain('onerror');
    expect(sanitized).not.toContain('onclick');
    expect(sanitized).not.toContain('onmouseover');
    expect(sanitized).not.toContain('onload');
    expect(sanitized).not.toContain('javascript:');
    expect(sanitized).not.toContain('vbscript:');
    expect(sanitized).not.toContain('data:text/html');
    expect(sanitized).not.toContain('data:image/svg+xml');
    expect(sanitized).not.toContain('<iframe');
    expect(sanitized).not.toContain('<svg');
    expect(sanitized).not.toContain('<style');
    expect(sanitized).not.toContain('<form');
    expect(sanitized).not.toContain('<input');
    expect(sanitized).not.toContain('secret comment');
  });

  test('preserves safe links, raster data images, headings, lists, and table spans', () => {
    const safe = [
      '<h2 id="sec-1">Overview</h2>',
      '<p>Visit <a href="https://example.com/docs" title="Docs">our docs</a> or <a href="mailto:team@example.com">email us</a> or <a href="#fn-1">jump</a>.</p>',
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="Logo" width="120" height="40" />',
      '<table><tr><th colspan="2">Summary</th></tr><tr><td>A</td><td rowspan="2">B</td></tr></table>',
    ].join('');

    const sanitized = sanitizeDocxHtml(safe);
    expect(sanitized).toContain('<h2 id="sec-1">Overview</h2>');
    expect(sanitized).toContain(
      '<a href="https://example.com/docs" title="Docs" target="_blank" rel="noopener noreferrer">our docs</a>',
    );
    expect(sanitized).toContain('<a href="mailto:team@example.com">email us</a>');
    expect(sanitized).toContain('<a href="#fn-1">jump</a>');
    expect(sanitized).toContain(
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="Logo" width="120" height="40">',
    );
    expect(sanitized).toContain('<th colspan="2">Summary</th>');
    expect(sanitized).toContain('<td rowspan="2">B</td>');
  });

  test('URL helpers enforce strict scheme allowlists', () => {
    expect(sanitizeHref('https://example.com')).toBe('https://example.com');
    expect(sanitizeHref('http://example.com')).toBe('http://example.com');
    expect(sanitizeHref('mailto:a@b.com')).toBe('mailto:a@b.com');
    expect(sanitizeHref('#section')).toBe('#section');
    expect(sanitizeHref('javascript:alert(1)')).toBeNull();
    expect(sanitizeHref('  \tJavaScript:alert(1)')).toBeNull();
    expect(sanitizeHref('data:text/html,hi')).toBeNull();

    expect(sanitizeImageSrc('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
    expect(sanitizeImageSrc('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(sanitizeImageSrc('data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(sanitizeImageSrc('javascript:alert(1)')).toBeNull();
  });
});

describe('documents viewer route', () => {
  test('serves HTML viewer and uses wildcard postMessage origin for opaque sandbox', async () => {
    const host = createFakeHost({
      definition: addon,
      manifest: parseAddonManifest(MANIFEST_JSON),
      grants: [{ id: 'files.read' }, { id: 'files.write' }],
    });
    try {
      const response = await host.callRoute('viewer', {
        method: 'GET',
        path: '/viewer',
        query: {},
      });
      expect(response.status).toBe(200);
      expect(String(response.body)).toContain('<!doctype html>');
      expect(String(response.body)).toContain('id="doc-content"');
    } finally {
      host.close();
    }

    const viewerAppSource = readFileSync(
      join(ADDON_ROOT, 'src', 'viewer', 'viewer-app.ts'),
      'utf8',
    );
    expect(viewerAppSource).toContain("window.parent.postMessage({ type: 'viewer.ready' }, '*')");
    expect(viewerAppSource).not.toContain('window.location.origin');
  });
});
