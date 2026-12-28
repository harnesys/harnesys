import { describe, expect, test } from 'bun:test';
import { renderAgentResultCardHtml, renderApprovalAskHtml } from './mcp-apps.apps.ts';
import {
  buildMcpAppCsp,
  escapeHtml,
  escapeJsonForScript,
  renderMcpAppDocument,
} from './mcp-apps.html.ts';
import { MCP_APP_FRAME_SANDBOX, McpAppValidationError } from './mcp-apps.schema.ts';

describe('MCP App HTML safety', () => {
  test('escapes HTML text and JSON script payloads', () => {
    expect(escapeHtml(`<img src=x onerror="a&b">'`)).toBe(
      '&lt;img src=x onerror=&quot;a&amp;b&quot;&gt;&#39;',
    );
    const json = escapeJsonForScript({
      text: '</script><script>alert(1)</script>',
      apiKey: 'should-not-leak',
      nested: { sessionToken: 'hidden', safe: 'ok' },
    });
    expect(json).not.toContain('</script>');
    expect(json).not.toContain('should-not-leak');
    expect(json).not.toContain('hidden');
    expect(json).toContain('\\u003c/script\\u003e');
    expect(json).toContain('ok');
  });

  test('builds restrictive CSP and filters unsafe domains', () => {
    const csp = buildMcpAppCsp({
      connectDomains: ['https://api.example.com', 'https://x.com; script-src *'],
      resourceDomains: ['https://cdn.example.com'],
      frameDomains: [],
    });
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('connect-src https://api.example.com');
    expect(csp).not.toContain('x.com; script-src');
    expect(csp).toContain("script-src 'unsafe-inline' https://cdn.example.com");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
  });

  test('renders documents with CSP, sandbox metadata and escaped embedded data', () => {
    const html = renderMcpAppDocument({
      title: '<b>Title</b>',
      data: { text: '</script><script>evil()</script>', accessToken: 'secret' },
      bodyHtml: '<main>hello</main>',
      script: '',
    });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain(
      `<meta name="harnesys:mcp-app-sandbox" content="${MCP_APP_FRAME_SANDBOX}">`,
    );
    expect(html).toContain('<title>&lt;b&gt;Title&lt;/b&gt;</title>');
    expect(html).toContain('\\u003c/script\\u003e');
    expect(html).not.toContain('secret');
  });
});

describe('Harnesys-exported MCP App renderers', () => {
  test('approval/ask form escapes every user field and omits secrets', () => {
    const html = renderApprovalAskHtml({
      approvalId: 'appr-1',
      title: '<img src=x onerror=alert(1)>',
      kind: 'tool',
      question: '</script><script>alert(1)</script>',
      options: [
        {
          id: 'approve-once',
          label: '<b>Approve</b>',
          description: 'Allow "once" & continue',
        },
      ],
      allowFreeText: true,
      toolName: 'approval_decide',
      secret: 'top-secret-value',
    });
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain('<meta name="harnesys:mcp-app-sandbox" content="allow-scripts">');
    expect(html).toContain('appr-1');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('value="approve-once"');
    expect(html).toContain('Allow &quot;once&quot; &amp; continue');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).not.toContain('top-secret-value');
    expect(() => renderApprovalAskHtml({ approvalId: '', question: 'q' })).toThrow(
      McpAppValidationError,
    );
  });

  test('agent result card escapes summary, details and status', () => {
    const html = renderAgentResultCardHtml({
      title: 'Run <finished>',
      status: '<b>ok</b>',
      summary: 'Done & verified',
      details: [{ label: 'Files', value: '<script>evil()</script>' }],
      authorization: 'Bearer nope',
    });
    expect(html).toContain('Run &lt;finished&gt;');
    expect(html).toContain('&lt;b&gt;ok&lt;/b&gt;');
    expect(html).toContain('Done &amp; verified');
    expect(html).toContain('&lt;script&gt;evil()&lt;/script&gt;');
    expect(html).not.toContain('<script>evil()</script>');
    expect(html).not.toContain('Bearer nope');
    expect(() => renderAgentResultCardHtml({ title: 'x' })).toThrow(McpAppValidationError);
  });

  test('renders apps that react to host data and tool-result/tool-input notifications', () => {
    const approval = renderApprovalAskHtml({ approvalId: 'a1', question: 'Proceed?', options: [] });
    expect(approval).toContain('id="harnesys-approval-root"');
    expect(approval).toContain('__MCP_APP_DATA__');
    expect(approval).toContain('ui/notifications/tool-result');
    expect(approval).toContain('ui/notifications/tool-input');
    expect(approval).toContain('structuredContent');
    expect(approval).toContain('app.onUpdate(render)');
    const result = renderAgentResultCardHtml({
      title: 'Done',
      summary: 'All set',
      details: [{ label: 'Files', value: '1' }],
    });
    expect(result).toContain('id="harnesys-agent-result-root"');
    expect(result).toContain('ui/notifications/tool-result');
    expect(result).toContain('app.onUpdate(render)');
  });
});
