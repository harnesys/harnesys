import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AddonViewerView } from '@/shared/api/addon-viewers';
import { sourceFileContentQueryKey } from '@/shared/api/files';
import {
  ADDON_VIEWER_SANDBOX,
  AddonViewerFrame,
  AddonViewerSurface,
  buildViewerInitMessage,
} from './addon-viewer-frame';
import { DisabledAddonViewerHint, optionalAddonViewerHint } from './disabled-addon-viewer-hint';

const VIEWER: AddonViewerView = {
  addonId: 'harnesys.drawio',
  id: 'viewer',
  title: 'Draw.io',
  extensions: ['.drawio'],
  route: '/viewer',
  mode: 'edit',
  create: false,
};

function findElement(
  node: ReactNode,
  match: (props: Record<string, unknown>) => boolean,
): ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child as ReactNode, match);
      if (found) {
        return found;
      }
    }
    return null;
  }
  if (!isValidElement(node)) {
    return null;
  }
  const props = node.props as Record<string, unknown>;
  if (match(props)) {
    return node;
  }
  return findElement(props.children as ReactNode, match);
}

function renderFrame(client: QueryClient): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <AddonViewerFrame orgId="org-1" projectId="proj-1" path="diagram.drawio" viewer={VIEWER} />
    </QueryClientProvider>,
  );
}

describe('AddonViewerFrame sandbox and error states', () => {
  test('sandbox attribute excludes allow-same-origin while preserving viewer capabilities', () => {
    const tokens = ADDON_VIEWER_SANDBOX.split(/\s+/);
    expect(tokens).not.toContain('allow-same-origin');
    expect(tokens).toContain('allow-scripts');
  });

  test('renders viewer HTML via srcDoc without allow-same-origin or blob URL', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(
      ['addon-viewer-document', 'org-1', VIEWER.addonId, VIEWER.route],
      '<!doctype html><html><body>Viewer</body></html>',
    );
    client.setQueryData(sourceFileContentQueryKey('proj-1', 'diagram.drawio'), '<mxfile />');

    const html = renderFrame(client);
    expect(html).toContain('data-testid="addon-viewer-pane"');
    expect(html).toContain('srcDoc=');
    expect(html).not.toContain('blob:');
    expect(html).not.toContain('allow-same-origin');
    expect(html).toContain(`sandbox="${ADDON_VIEWER_SANDBOX}"`);
  });

  test('renders a clear error state with Retry button when file content fails to load', () => {
    let retried = 0;
    const element = AddonViewerSurface({
      title: VIEWER.title,
      html: '<!doctype html><html><body>Viewer</body></html>',
      docError: null,
      contentError: 'Permission denied',
      onRetryDoc: () => undefined,
      onRetryContent: () => {
        retried += 1;
      },
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('data-testid="addon-viewer-content-error"');
    expect(html).toContain('Permission denied');
    expect(html).toContain('data-testid="addon-viewer-retry"');
    expect(html).toContain('Retry');
    expect(html).not.toContain('animate-spin');

    const retryBtn = findElement(element, (p) => p['data-testid'] === 'addon-viewer-retry');
    expect(retryBtn).not.toBeNull();
    (retryBtn?.props as { onClick?: () => void } | undefined)?.onClick?.();
    expect(retried).toBe(1);
  });

  test('renders a clear error state with Retry button when viewer document fails to load', () => {
    let retried = 0;
    const element = AddonViewerSurface({
      title: VIEWER.title,
      html: null,
      docError: 'Failed to load viewer document (502)',
      contentError: null,
      onRetryDoc: () => {
        retried += 1;
      },
      onRetryContent: () => undefined,
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('data-testid="addon-viewer-doc-error"');
    expect(html).toContain('Failed to load viewer document (502)');
    expect(html).toContain('Retry');
    expect(html).not.toContain('animate-spin');

    const retryBtn = findElement(element, (p) => p['data-testid'] === 'addon-viewer-doc-retry');
    expect(retryBtn).not.toBeNull();
    (retryBtn?.props as { onClick?: () => void } | undefined)?.onClick?.();
    expect(retried).toBe(1);
  });

  test('built-in drawio viewer posts messages to wildcard origin for opaque srcDoc sandbox', () => {
    const drawioViewerPath = resolve(
      import.meta.dir,
      '../../../../../../add-ons/harnesys.drawio/src/viewer-html.ts',
    );
    const source = readFileSync(drawioViewerPath, 'utf8');
    expect(source).toContain("window.parent.postMessage(message, '*')");
    expect(source).not.toContain('window.parent.postMessage(message, window.location.origin)');
  });

  test('buildViewerInitMessage includes encoding only for binary viewers and renders binary viewers sandboxed', () => {
    const theme = { dark: true, colors: { '--background': '#000' } };
    expect(
      buildViewerInitMessage({ path: 'diagram.drawio', content: '<mxfile />', theme }),
    ).toEqual({
      type: 'viewer.init',
      path: 'diagram.drawio',
      content: '<mxfile />',
      theme,
    });
    expect(
      buildViewerInitMessage({
        path: 'report.docx',
        content: 'UEsDBAo=',
        encoding: 'base64',
        theme,
      }),
    ).toEqual({
      type: 'viewer.init',
      path: 'report.docx',
      content: 'UEsDBAo=',
      encoding: 'base64',
      theme,
    });

    const binaryViewer: AddonViewerView = {
      addonId: 'harnesys.documents',
      id: 'documents-viewer',
      title: 'Documents',
      extensions: ['.docx', '.xlsx', '.xls'],
      route: '/viewer',
      mode: 'view',
      encoding: 'base64',
      create: false,
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(
      ['addon-viewer-document', 'org-1', binaryViewer.addonId, binaryViewer.route],
      '<!doctype html><html><body>Documents Viewer</body></html>',
    );
    client.setQueryData(['addon-viewer-binary', 'proj-1', 'report.docx'], 'UEsDBAo=');

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AddonViewerFrame
          orgId="org-1"
          projectId="proj-1"
          path="report.docx"
          viewer={binaryViewer}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain('data-testid="addon-viewer-pane"');
    expect(html).toContain('srcDoc=');
    expect(html).not.toContain('allow-same-origin');
    expect(html).toContain(`sandbox="${ADDON_VIEWER_SANDBOX}"`);
  });

  test('renders clear enable-Documents-addon hint when Documents add-on is disabled', () => {
    const docxHint = optionalAddonViewerHint({
      source: 'project',
      projectId: 'proj-1',
      path: 'contracts/msa.docx',
    });
    expect(docxHint).toEqual({
      addonId: 'harnesys.documents',
      addonTitle: 'Documents',
      formatLabel: 'Word (.docx)',
    });

    const xlsxHint = optionalAddonViewerHint({
      source: 'project',
      projectId: 'proj-1',
      path: 'finance/q4.xlsx',
    });
    expect(xlsxHint?.addonId).toBe('harnesys.documents');
    expect(xlsxHint?.formatLabel).toBe('Excel (.xlsx)');

    expect(
      optionalAddonViewerHint({
        source: 'project',
        projectId: 'proj-1',
        path: 'docs/report.pdf',
      }),
    ).toBeNull();

    expect(docxHint).not.toBeNull();
    const html = renderToStaticMarkup(
      <DisabledAddonViewerHint
        hint={docxHint ?? { addonId: '', addonTitle: '', formatLabel: '' }}
        path="contracts/msa.docx"
      />,
    );
    expect(html).toContain('data-testid="disabled-addon-viewer-hint"');
    expect(html).toContain('Enable the Documents add-on');
    expect(html).toContain('harnesys.documents');
    expect(html).toContain('contracts/msa.docx');
  });
});
