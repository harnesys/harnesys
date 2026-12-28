import { describe, expect, test } from 'bun:test';
import type { LspDiagnostic } from '../../domain/lsp/lsp.port.ts';
import { LspDiagnosticsHub, type OrgDiagnosticsFrame } from './lsp-diagnostics-hub.ts';

const diagnostic: LspDiagnostic = {
  path: 'index.html',
  line: 0,
  character: 0,
  endLine: 0,
  endCharacter: 1,
  severity: 'warning',
  message: 'warning',
  source: 'markuplint',
};

function frame(serverId: string, path = 'index.html'): OrgDiagnosticsFrame {
  return {
    orgId: 'org-1',
    cwd: '/repo',
    serverId,
    path,
    diagnostics: [diagnostic],
  };
}

describe('LspDiagnosticsHub', () => {
  test('clearing a file server publishes an empty frame to live listeners', () => {
    const hub = new LspDiagnosticsHub();
    const received: OrgDiagnosticsFrame[] = [];
    hub.subscribe('org-1', (item) => received.push(item));
    hub.publish(frame('file:markuplint'));
    received.length = 0;
    hub.clearServer('org-1', 'markuplint');
    expect(received).toEqual([{ ...frame('file:markuplint'), diagnostics: [] }]);
    received.length = 0;
    hub.subscribe('org-1', (item) => received.push(item));
    expect(received).toEqual([]);
  });

  test('clearing an org publishes empty frames for every cached server', () => {
    const hub = new LspDiagnosticsHub();
    const received: OrgDiagnosticsFrame[] = [];
    hub.subscribe('org-1', (item) => received.push(item));
    hub.publish(frame('file:html'));
    hub.publish(frame('plugin:test:eslint', 'app.ts'));
    received.length = 0;
    hub.clearOrg('org-1');
    expect(received.map((item) => [item.serverId, item.path, item.diagnostics])).toEqual([
      ['file:html', 'index.html', []],
      ['plugin:test:eslint', 'app.ts', []],
    ]);
  });
});
