import { describe, expect, test } from 'bun:test';
import { validateWorkflowSpec } from './validate-spec.ts';

function graphWith(node: Record<string, unknown>, extraEdges: unknown[] = []) {
  return {
    meta: { name: 'Integration' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'step', ...node },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'step' },
        { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ...extraEdges,
      ],
    },
  };
}

function codesOf(spec: unknown): string[] {
  return validateWorkflowSpec(spec).issues.map((issue) => issue.code);
}

describe('http and tool workflow node validation', () => {
  test('accepts http and tool nodes with Vault refs and output schemas', () => {
    const http = validateWorkflowSpec(
      graphWith({
        type: 'http',
        method: 'POST',
        url: 'https://api.example.test/items/{{ inputs.id }}',
        headers: {
          Authorization: 'Bearer ${secret:API_TOKEN}',
          'X-Request': '{{ inputs.requestId }}',
        },
        query: { region: '{{ inputs.region }}' },
        body: { apiKey: '${secret:API_KEY}', label: '{{ inputs.label }}' },
        auth: 'secret:API_TOKEN',
        outputSchema: { type: 'object', properties: { id: { type: 'string' } } },
      }),
    );
    expect(http.issues).toEqual([]);
    expect(http.valid).toBe(true);

    const tool = validateWorkflowSpec(
      graphWith({
        type: 'tool',
        name: 'github__list_issues',
        input: { repo: '{{ inputs.repo }}', token: '${secret:GH_TOKEN}' },
        outputSchema: { type: 'array' },
      }),
    );
    expect(tool.issues).toEqual([]);
    expect(tool.valid).toBe(true);
  });

  test('rejects literal secrets in tool.input sensitive keys and allows Vault refs', () => {
    for (const input of [
      { token: 'literal-token' },
      { headers: { 'X-API-Key': 'literal-key' } },
      { nested: [{ password: 'literal-password' }] },
    ]) {
      const result = validateWorkflowSpec(
        graphWith({ type: 'tool', name: 'github__list_issues', input }),
      );
      expect(result.valid).toBe(false);
      expect(result.issues.map((issue) => issue.code)).toContain('secret_literal_forbidden');
    }
    const allowed = validateWorkflowSpec(
      graphWith({
        type: 'tool',
        name: 'github__list_issues',
        input: {
          token: '${secret:GH_TOKEN}',
          headers: { 'X-API-Key': 'secret:API_KEY' },
          filter: '{{ inputs.repo }}',
        },
      }),
    );
    expect(allowed.valid).toBe(true);
    expect(allowed.issues).toEqual([]);
  });

  test('warns when GET/HEAD declares a body', () => {
    for (const method of ['GET', 'HEAD']) {
      const result = validateWorkflowSpec(
        graphWith({
          type: 'http',
          method,
          url: 'https://api.example.test/items',
          body: { ignored: true },
        }),
      );
      expect(result.valid).toBe(true);
      expect(result.issues).toContainEqual(
        expect.objectContaining({ code: 'http_body_ignored', severity: 'warning' }),
      );
    }
  });

  test('rejects literal secrets in auth, headers, query, body and URL', () => {
    const literalAuth = validateWorkflowSpec(
      graphWith({
        type: 'http',
        method: 'GET',
        url: 'https://api.example.test',
        auth: 'Bearer literal-token',
      }),
    );
    expect(literalAuth.valid).toBe(false);
    const authIssue = literalAuth.issues.find((issue) => issue.path.includes('auth'));
    expect(authIssue?.action).toContain('Vault');

    for (const node of [
      {
        type: 'http',
        method: 'GET',
        url: 'https://api.example.test',
        headers: { Authorization: 'Bearer literal-token' },
      },
      {
        type: 'http',
        method: 'GET',
        url: 'https://api.example.test',
        query: { api_key: 'literal-key' },
      },
      {
        type: 'http',
        method: 'POST',
        url: 'https://api.example.test',
        body: { password: 'literal-password' },
      },
      {
        type: 'http',
        method: 'GET',
        url: 'https://api.example.test?access_token=literal-token',
      },
    ]) {
      const result = validateWorkflowSpec(graphWith(node));
      expect(result.valid).toBe(false);
      expect(codesOf(graphWith(node))).toContain('secret_literal_forbidden');
    }
  });

  test('checks static URLs and forbids workflow control tools', () => {
    const badUrl = validateWorkflowSpec(
      graphWith({ type: 'http', method: 'GET', url: 'ftp://example.test/file' }),
    );
    expect(badUrl.valid).toBe(false);
    expect(
      codesOf(graphWith({ type: 'http', method: 'GET', url: 'ftp://example.test/file' })),
    ).toContain('http_invalid_url');

    const forbidden = validateWorkflowSpec(
      graphWith({ type: 'tool', name: 'workflow_run', input: {} }),
    );
    expect(forbidden.valid).toBe(false);
    expect(codesOf(graphWith({ type: 'tool', name: 'workflow_run', input: {} }))).toContain(
      'tool_not_allowed',
    );
  });

  test('validates templates in http and tool fields', () => {
    const result = validateWorkflowSpec(
      graphWith({
        type: 'http',
        method: 'POST',
        url: 'https://api.example.test/{{ inputs.id }}',
        body: { nested: ['{{ steps.missing.output }}'] },
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'unknown_step_reference')).toBe(true);
  });
});
