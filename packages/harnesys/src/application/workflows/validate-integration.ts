import type { HttpNode, ToolNode, WorkflowValidationIssue } from '@harnesys/contracts';
import { addValidationIssue, type IssuePath, isRecord } from './validation-utils.ts';

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'apikey',
  'x-auth-token',
  'x-access-token',
  'x-secret',
]);

const SECRET_KEY_PATTERN =
  /^(?:authorization|proxy-authorization|cookie|api[-_]?key|apikey|secret|password|passwd|token|access[-_]?token|refresh[-_]?token|id[-_]?token|auth[-_]?token|client[-_]?secret|private[-_]?key)$/i;

const SECRET_VAULT_REF =
  /\$\{secret:[A-Za-z][A-Za-z0-9_-]{0,63}\}|^secret:[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const TEMPLATE_VALUE = /\{\{[\s\S]*?\}\}/;

export const WORKFLOW_FORBIDDEN_TOOL_NAMES: ReadonlySet<string> = new Set([
  'ask_user',
  'map',
  'wait',
  'workflow_list',
  'workflow_get',
  'workflow_create',
  'workflow_update',
  'workflow_validate',
  'workflow_publish',
  'workflow_archive',
  'workflow_run',
  'workflow_status',
  'workflow_events',
  'workflow_control',
  'workflow_step_retry',
  'workflow_templates_list',
  'workflow_template_instantiate',
  'workflow_export',
  'workflow_import',
]);

export function isForbiddenWorkflowToolName(name: string): boolean {
  return WORKFLOW_FORBIDDEN_TOOL_NAMES.has(name) || name.startsWith('workflow_');
}

function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERN.test(key.trim());
}

function hasSecretVaultRef(value: string): boolean {
  return SECRET_VAULT_REF.test(value) || /\$\{secret:[A-Za-z][A-Za-z0-9_-]{0,63}\}/.test(value);
}

function isDynamicOrVaultSecretValue(value: string): boolean {
  return hasSecretVaultRef(value) || TEMPLATE_VALUE.test(value);
}

function addLiteralSecretIssue(input: {
  issues: WorkflowValidationIssue[];
  path: IssuePath;
  nodeType: 'http' | 'tool';
  nodeId: string;
  field: string;
  message: string;
}): void {
  addValidationIssue(input.issues, {
    path: input.path,
    code: 'secret_literal_forbidden',
    message: `${input.nodeType} "${input.nodeId}" ${input.field}: ${input.message}`,
    nodeId: input.nodeId,
    action: `Move the secret into the Vault and reference it as secret:NAME (or \${secret:NAME}); literal secrets are not allowed in workflow specs.`,
  });
}

function validateSecretKeyMap(input: {
  value: unknown;
  field: 'headers' | 'query';
  node: HttpNode;
  path: IssuePath;
  issues: WorkflowValidationIssue[];
}): void {
  const { value, field, node, path, issues } = input;
  if (!isRecord(value)) {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    const sensitiveHeader =
      field === 'headers' && SENSITIVE_HEADER_NAMES.has(key.trim().toLowerCase());
    const sensitiveKey = field === 'query' && isSecretKey(key);
    if (!sensitiveHeader && !sensitiveKey) {
      continue;
    }
    const ok =
      typeof entry === 'string' &&
      (field === 'headers' ? hasSecretVaultRef(entry) : isDynamicOrVaultSecretValue(entry));
    if (!ok) {
      addLiteralSecretIssue({
        issues,
        path: [...path, key],
        nodeType: 'http',
        nodeId: node.id,
        field: `${field}.${key}`,
        message: `literal secret value in ${field}.${key}; use a Vault secret reference instead`,
      });
    }
  }
}

function validateBodySecrets(input: {
  value: unknown;
  node: HttpNode;
  path: IssuePath;
  issues: WorkflowValidationIssue[];
}): void {
  const { value, node, path, issues } = input;
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      validateBodySecrets({ value: entry, node, path: [...path, index], issues });
    }
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (isSecretKey(key)) {
      const ok =
        typeof entry === 'string'
          ? isDynamicOrVaultSecretValue(entry)
          : entry === null || typeof entry === 'object';
      if (!ok) {
        addLiteralSecretIssue({
          issues,
          path: [...path, key],
          nodeType: 'http',
          nodeId: node.id,
          field: `body.${key}`,
          message: `literal secret value in body.${key}; use a Vault secret reference instead`,
        });
      }
    }
    if (typeof entry === 'object' && entry !== null) {
      validateBodySecrets({ value: entry, node, path: [...path, key], issues });
    }
  }
}

function validateUrlSecrets(input: {
  node: HttpNode;
  path: IssuePath;
  issues: WorkflowValidationIssue[];
}): void {
  const { node, path, issues } = input;
  if (node.url.includes('{{')) {
    // Templated URLs cannot be parsed statically; still reject embedded userinfo.
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/@]*@/.test(node.url)) {
      addLiteralSecretIssue({
        issues,
        path: [...path, 'url'],
        nodeType: 'http',
        nodeId: node.id,
        field: 'url',
        message: 'URL userinfo is not allowed; use auth with a Vault reference',
      });
    }
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(node.url);
  } catch {
    addValidationIssue(issues, {
      path: [...path, 'url'],
      code: 'http_invalid_url',
      message: `http "${node.id}" url is not a valid URL: "${node.url}"`,
      nodeId: node.id,
      action:
        'Set http.url to an absolute https:// URL (templates like {{ inputs.url }} are allowed).',
    });
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    addValidationIssue(issues, {
      path: [...path, 'url'],
      code: 'http_invalid_url',
      message: `http "${node.id}" url must use http or https, got "${parsed.protocol}"`,
      nodeId: node.id,
      action: 'Use an https:// URL for http steps.',
    });
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    addLiteralSecretIssue({
      issues,
      path: [...path, 'url'],
      nodeType: 'http',
      nodeId: node.id,
      field: 'url',
      message: 'URL userinfo is not allowed; use auth with a Vault reference',
    });
  }
  for (const key of new Set(parsed.searchParams.keys())) {
    if (!isSecretKey(key)) {
      continue;
    }
    const values = parsed.searchParams.getAll(key);
    if (values.some((value) => !isDynamicOrVaultSecretValue(value))) {
      addLiteralSecretIssue({
        issues,
        path: [...path, 'url'],
        nodeType: 'http',
        nodeId: node.id,
        field: `url query ${key}`,
        message: `literal secret value in URL query parameter "${key}"; use a Vault secret reference instead`,
      });
    }
  }
}

export function validateHttpIntegrationFields(
  node: HttpNode,
  path: IssuePath,
  issues: WorkflowValidationIssue[],
): void {
  validateUrlSecrets({ node, path, issues });
  validateSecretKeyMap({
    value: node.headers,
    field: 'headers',
    node,
    path: [...path, 'headers'],
    issues,
  });
  validateSecretKeyMap({
    value: node.query,
    field: 'query',
    node,
    path: [...path, 'query'],
    issues,
  });
  if (node.body !== undefined) {
    validateBodySecrets({ value: node.body, node, path: [...path, 'body'], issues });
    if (node.method === 'GET' || node.method === 'HEAD') {
      addValidationIssue(issues, {
        path: [...path, 'body'],
        code: 'http_body_ignored',
        message: `http "${node.id}" declares a body for ${node.method}; ${node.method} requests do not send a body`,
        nodeId: node.id,
        severity: 'warning',
        action: `Remove http.body or switch http.method to POST, PUT, PATCH or DELETE.`,
      });
    }
  }
  if (node.headers !== undefined && Object.keys(node.headers).length > 100) {
    addValidationIssue(issues, {
      path: [...path, 'headers'],
      code: 'limit_http_headers',
      message: `http "${node.id}" declares more than 100 headers`,
      nodeId: node.id,
      action: 'Reduce http.headers to 100 entries or fewer.',
    });
  }
  if (node.query !== undefined && Object.keys(node.query).length > 100) {
    addValidationIssue(issues, {
      path: [...path, 'query'],
      code: 'limit_http_query',
      message: `http "${node.id}" declares more than 100 query parameters`,
      nodeId: node.id,
      action: 'Reduce http.query to 100 entries or fewer.',
    });
  }
}

function validateToolSecrets(input: {
  value: unknown;
  node: ToolNode;
  path: IssuePath;
  issues: WorkflowValidationIssue[];
}): void {
  const { value, node, path, issues } = input;
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      validateToolSecrets({ value: entry, node, path: [...path, index], issues });
    }
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    const sensitive = isSecretKey(key) || SENSITIVE_HEADER_NAMES.has(key.trim().toLowerCase());
    if (sensitive && typeof entry === 'string' && !isDynamicOrVaultSecretValue(entry)) {
      addLiteralSecretIssue({
        issues,
        path: [...path, key],
        nodeType: 'tool',
        nodeId: node.id,
        field: `input.${key}`,
        message: `literal secret value in input.${key}; use a Vault secret reference instead`,
      });
    }
    if (typeof entry === 'object' && entry !== null) {
      validateToolSecrets({ value: entry, node, path: [...path, key], issues });
    }
  }
}

export function validateToolIntegrationFields(
  node: ToolNode,
  path: IssuePath,
  issues: WorkflowValidationIssue[],
): void {
  if (isForbiddenWorkflowToolName(node.name)) {
    addValidationIssue(issues, {
      path: [...path, 'name'],
      code: 'tool_not_allowed',
      message: `tool "${node.id}" cannot call "${node.name}" from a workflow step`,
      nodeId: node.id,
      action:
        'Workflow tool steps cannot call workflow_* or interactive tools (ask_user, map, wait); use a concrete MCP or pack tool name.',
    });
  }
  validateToolSecrets({ value: node.input, node, path: [...path, 'input'], issues });
}
