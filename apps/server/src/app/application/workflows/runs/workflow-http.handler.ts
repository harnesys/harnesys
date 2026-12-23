import type { HttpNode, WorkflowErrorCode, WorkflowHttpQuery } from '@harnesys/contracts';
import { effectiveStepTimeoutMs, renderTemplate, renderTemplatesDeep } from 'harnesys';
import { WorkflowVaultSecretMissingError } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import {
  redactWorkflowSecretDetails,
  redactWorkflowSecretText,
  redactWorkflowSecretValues,
  resolveWorkflowVaultFields,
  type WorkflowVaultSecretValue,
} from '../../../domain/workflow/definition/workflow-vault-resolver.ts';
import type {
  WorkflowHttpRequestInput,
  WorkflowHttpRunOutcome,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import {
  authHeaderOf,
  DEFAULT_INTEGRATION_TIMEOUT_MS,
  hasHeader,
  type IntegrationHandlerDeps,
  missingVaultOutcome,
  stringifyBody,
} from './workflow-integration.shared.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

const SENSITIVE_RESPONSE_HEADERS = new Set([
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

const ERROR_BODY_PREVIEW_LIMIT = 2000;

interface RenderedHttpFields {
  url: string;
  headers: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  auth?: unknown;
}

function renderedAuthOf(node: HttpNode, ctx: AttemptContext): unknown {
  if (node.auth === undefined) {
    return undefined;
  }
  if (typeof node.auth === 'string') {
    return node.auth;
  }
  return {
    ...node.auth,
    ...(node.auth.username === undefined
      ? {}
      : { username: renderTemplate(node.auth.username, ctx.expressionContext) }),
  };
}

function renderHttpFields(node: HttpNode, ctx: AttemptContext): RenderedHttpFields {
  const context = ctx.expressionContext;
  const auth = renderedAuthOf(node, ctx);
  return {
    url: renderTemplate(node.url, context),
    headers:
      node.headers === undefined
        ? {}
        : (renderTemplatesDeep(node.headers, context) as Record<string, string>),
    ...(node.query === undefined
      ? {}
      : { query: renderTemplatesDeep(node.query, context) as WorkflowHttpQuery }),
    ...(node.body === undefined ? {} : { body: renderTemplatesDeep(node.body, context) }),
    ...(auth === undefined ? {} : { auth }),
  };
}

function buildHttpRequest(
  node: HttpNode,
  rendered: RenderedHttpFields,
  resolved: Record<string, unknown>,
): Omit<WorkflowHttpRequestInput, 'orgId' | 'runId' | 'stepPathKey' | 'attempt' | 'timeoutMs'> {
  const headers: Record<string, string> = {
    ...((resolved.headers as Record<string, string> | undefined) ?? {}),
  };
  if (resolved.auth !== undefined) {
    authHeaderOf(resolved.auth, headers);
  }
  let bodyText: string | undefined;
  if (resolved.body !== undefined && node.method !== 'GET' && node.method !== 'HEAD') {
    const prepared = stringifyBody(resolved.body);
    bodyText = prepared.text;
    if (prepared.json && !hasHeader(headers, 'content-type')) {
      headers['content-type'] = 'application/json';
    }
  }
  const query =
    resolved.query === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(resolved.query as Record<string, unknown>).map(([key, value]) => [
            key,
            String(value),
          ]),
        );
  return {
    method: node.method,
    url: String(resolved.url ?? rendered.url),
    headers,
    ...(query === undefined ? {} : { query }),
    ...(bodyText === undefined ? {} : { body: bodyText }),
  };
}

function failureOutcome(input: {
  ctx: AttemptContext;
  node: HttpNode;
  code: WorkflowErrorCode;
  message: string;
  failureKind: 'failed' | 'timeout';
  details?: Record<string, unknown>;
}): AttemptOutcome {
  return {
    kind: 'failed',
    error: {
      code: input.code,
      message: input.message,
      nodeId: input.node.id,
      pathKey: input.ctx.pathKey,
      ...(input.details === undefined ? {} : { details: input.details }),
    },
    failureKind: input.failureKind,
  };
}

function responseHeadersOf(
  headers: Record<string, string>,
  redactText: (text: string) => string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    out[key] = SENSITIVE_RESPONSE_HEADERS.has(key.trim().toLowerCase())
      ? '[redacted]'
      : redactText(value);
  }
  return out;
}

function bodyPreviewOf(
  body: unknown,
  redactText: (text: string) => string,
): { bodyPreview: string; bodyTruncated: boolean } {
  let text: string;
  if (typeof body === 'string') {
    text = body;
  } else if (body === null || body === undefined) {
    text = '';
  } else {
    try {
      text = JSON.stringify(body) ?? '';
    } catch {
      text = String(body);
    }
  }
  const redacted = redactText(text);
  if (redacted.length <= ERROR_BODY_PREVIEW_LIMIT) {
    return { bodyPreview: redacted, bodyTruncated: false };
  }
  return {
    bodyPreview: `${redacted.slice(0, ERROR_BODY_PREVIEW_LIMIT)}…[truncated ${redacted.length - ERROR_BODY_PREVIEW_LIMIT} chars]`,
    bodyTruncated: true,
  };
}

function httpOkOutcome(input: {
  ctx: AttemptContext;
  node: HttpNode;
  outcome: Extract<WorkflowHttpRunOutcome, { status: 'ok' }>;
  safeUrl: string;
  secretValues: readonly WorkflowVaultSecretValue[];
  redactText: (text: string) => string;
  redactDetails: (details: Record<string, unknown>) => Record<string, unknown>;
}): AttemptOutcome {
  const { outcome, node, safeUrl, secretValues, redactText, redactDetails, ctx } = input;
  const responseHeaders = responseHeadersOf(outcome.headers, redactText);
  const responseBody = redactWorkflowSecretValues(outcome.body, secretValues);
  if (!outcome.ok) {
    const preview = bodyPreviewOf(responseBody, redactText);
    return failureOutcome({
      ctx,
      node,
      code: 'http_failed',
      message: `http "${node.id}" ${node.method} ${safeUrl} returned status ${outcome.statusCode}`,
      failureKind: 'failed',
      details: redactDetails({
        method: node.method,
        url: safeUrl,
        status: outcome.statusCode,
        ...preview,
        durationMs: outcome.durationMs,
      }),
    });
  }
  return {
    kind: 'ok',
    output: {
      status: outcome.statusCode,
      ok: outcome.ok,
      headers: responseHeaders,
      body: responseBody,
    },
  };
}

function httpOutcomeResult(input: {
  ctx: AttemptContext;
  node: HttpNode;
  outcome: WorkflowHttpRunOutcome;
  timeoutMs: number;
  safeUrl: string;
  secretValues: readonly WorkflowVaultSecretValue[];
  redactText: (text: string) => string;
  redactDetails: (details: Record<string, unknown>) => Record<string, unknown>;
}): AttemptOutcome {
  const { outcome, node, safeUrl, redactText, redactDetails, ctx, timeoutMs } = input;
  if (outcome.status === 'ok') {
    return httpOkOutcome({ ...input, outcome });
  }
  if (outcome.status === 'cancelled') {
    return {
      kind: 'cancelled',
      error: {
        code: 'cancelled',
        message: outcome.reason === undefined ? 'http step cancelled' : redactText(outcome.reason),
        nodeId: node.id,
        pathKey: ctx.pathKey,
      },
    };
  }
  if (outcome.status === 'timeout') {
    return failureOutcome({
      ctx,
      node,
      code: 'http_timeout',
      message: `http "${node.id}" timed out after ${timeoutMs}ms`,
      failureKind: 'timeout',
      details: { timeoutMs },
    });
  }
  if (outcome.status === 'unavailable') {
    return failureOutcome({
      ctx,
      node,
      code: 'http_failed',
      message: redactText(outcome.message),
      failureKind: 'failed',
      ...(outcome.details === undefined ? {} : { details: redactDetails(outcome.details) }),
    });
  }
  return failureOutcome({
    ctx,
    node,
    code: 'http_failed',
    message: redactText(outcome.message),
    failureKind: 'failed',
    details: redactDetails({
      method: node.method,
      url: safeUrl,
      durationMs: outcome.durationMs,
      ...(outcome.details ?? {}),
    }),
  });
}

export async function executeHttpAttempt(
  ctx: AttemptContext,
  deps: IntegrationHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as HttpNode;
  const rendered = renderHttpFields(node, ctx);
  let resolved: Record<string, unknown>;
  let secretValues: WorkflowVaultSecretValue[];
  try {
    const result = await resolveWorkflowVaultFields({
      orgId: ctx.session.run.orgId,
      nodeId: node.id,
      nodeType: 'http',
      fields: {
        url: rendered.url,
        headers: rendered.headers,
        ...(rendered.query === undefined ? {} : { query: rendered.query }),
        ...(rendered.body === undefined ? {} : { body: rendered.body }),
        ...(rendered.auth === undefined ? {} : { auth: rendered.auth }),
      },
      secrets: deps.secrets,
    });
    resolved = result.fields;
    secretValues = result.secretValues;
  } catch (error) {
    if (error instanceof WorkflowVaultSecretMissingError) {
      return missingVaultOutcome(ctx, node.id, error);
    }
    throw error;
  }
  const request = buildHttpRequest(node, rendered, resolved);
  const timeoutMs = effectiveStepTimeoutMs(node) ?? DEFAULT_INTEGRATION_TIMEOUT_MS;
  const outcome = await deps.http.execute({
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    ...request,
    timeoutMs,
  });
  const redactText = (text: string): string => redactWorkflowSecretText(text, secretValues);
  const redactDetails = (details: Record<string, unknown>): Record<string, unknown> =>
    redactWorkflowSecretDetails(details, secretValues);
  return httpOutcomeResult({
    ctx,
    node,
    outcome,
    timeoutMs,
    safeUrl: redactText(request.url),
    secretValues,
    redactText,
    redactDetails,
  });
}
