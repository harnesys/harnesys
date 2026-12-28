import { escapeHtml, renderMcpAppDocument } from './mcp-apps.html.ts';
import { McpAppValidationError } from './mcp-apps.schema.ts';
import { AGENT_RESULT_SCRIPT, APPROVAL_SCRIPT } from './mcp-apps.scripts.ts';
export interface ApprovalAskOption {
  id: string;
  label: string;
  description?: string;
}

export interface ApprovalAskData {
  approvalId: string;
  question: string;
  title?: string;
  kind?: string;
  options: ApprovalAskOption[];
  allowFreeText?: boolean;
  toolName?: string;
  context?: string;
}

type OptionalString = string | undefined;

function readOptionalString(record: Record<string, unknown>, key: string): OptionalString {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

function parseApprovalOption(value: unknown): ApprovalAskOption | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || typeof record.label !== 'string') {
    return null;
  }
  if (record.id.length === 0 || record.label.length === 0) {
    return null;
  }
  const description = readOptionalString(record, 'description');
  return {
    id: record.id,
    label: record.label,
    ...(description === undefined ? {} : { description }),
  };
}

/**
 * Validates approval/ask form input. Unknown keys (including accidental
 * secrets) are dropped rather than rendered.
 */
export function normalizeApprovalAskInput(input: unknown): ApprovalAskData {
  if (typeof input !== 'object' || input === null) {
    throw new McpAppValidationError('Invalid approval app data: expected object');
  }
  const record = input as Record<string, unknown>;
  if (typeof record.approvalId !== 'string' || record.approvalId.length === 0) {
    throw new McpAppValidationError('Invalid approval app data: approvalId is required');
  }
  if (typeof record.question !== 'string' || record.question.trim().length === 0) {
    throw new McpAppValidationError('Invalid approval app data: question is required');
  }
  const rawOptions = Array.isArray(record.options) ? record.options : [];
  const options: ApprovalAskOption[] = [];
  for (const item of rawOptions.slice(0, 20)) {
    const option = parseApprovalOption(item);
    if (option === null) {
      throw new McpAppValidationError('Invalid approval app data: malformed option');
    }
    options.push(option);
  }
  const title = readOptionalString(record, 'title');
  const kind = readOptionalString(record, 'kind');
  const toolName = readOptionalString(record, 'toolName');
  const context = readOptionalString(record, 'context');
  return {
    approvalId: record.approvalId,
    question: record.question,
    options,
    allowFreeText: record.allowFreeText === true,
    ...(title === undefined ? {} : { title }),
    ...(kind === undefined ? {} : { kind }),
    ...(toolName === undefined ? {} : { toolName }),
    ...(context === undefined ? {} : { context }),
  };
}

function renderApprovalOptions(options: ApprovalAskOption[]): string {
  if (options.length === 0) {
    return '';
  }
  const items = options.map((option) => {
    const description =
      option.description === undefined
        ? ''
        : `<span class="option-desc">${escapeHtml(option.description)}</span>`;
    return [
      '<label class="option">',
      `<input type="radio" name="option" value="${escapeHtml(option.id)}">`,
      `<span><span>${escapeHtml(option.label)}</span>${description}</span>`,
      '</label>',
    ].join('');
  });
  return `<div class="options" role="radiogroup">${items.join('')}</div>`;
}

export function renderApprovalAskHtml(input: unknown): string {
  const data = normalizeApprovalAskInput(input);
  const heading = escapeHtml(data.title ?? 'Approval required');
  const kind =
    data.kind === undefined ? '' : ` <span class="badge">${escapeHtml(data.kind)}</span>`;
  const context =
    data.context === undefined ? '' : `<p class="status">${escapeHtml(data.context)}</p>`;
  const options = renderApprovalOptions(data.options);
  const note =
    data.allowFreeText === true
      ? '<label for="harnesys-approval-note">Note (optional)</label><textarea id="harnesys-approval-note" name="note"></textarea>'
      : '';
  const body = [
    '<main class="card" id="harnesys-approval-root">',
    `<h1>${heading}${kind}</h1>`,
    `<p>${escapeHtml(data.question)}</p>`,
    context,
    '<form id="harnesys-approval-form">',
    options,
    note,
    '<button type="submit">Submit</button>',
    '</form>',
    '<div id="harnesys-approval-status" class="status" role="status"></div>',
    '</main>',
  ].join('\n');
  return renderMcpAppDocument({
    title: data.title ?? 'Approval required',
    data,
    bodyHtml: body,
    script: APPROVAL_SCRIPT,
  });
}

export interface AgentResultDetail {
  label: string;
  value: string;
}

export interface AgentResultData {
  title: string;
  status: string;
  summary: string;
  details: AgentResultDetail[];
}

function parseAgentResultDetail(value: unknown): AgentResultDetail | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.label !== 'string' || typeof record.value !== 'string') {
    return null;
  }
  return { label: record.label, value: record.value };
}

export function normalizeAgentResultInput(input: unknown): AgentResultData {
  if (typeof input !== 'object' || input === null) {
    throw new McpAppValidationError('Invalid agent result data: expected object');
  }
  const record = input as Record<string, unknown>;
  const title = readOptionalString(record, 'title');
  const summary = readOptionalString(record, 'summary');
  const status = readOptionalString(record, 'status');
  if (title === undefined || title.trim().length === 0) {
    throw new McpAppValidationError('Invalid agent result data: title is required');
  }
  if (summary === undefined) {
    throw new McpAppValidationError('Invalid agent result data: summary is required');
  }
  const rawDetails = Array.isArray(record.details) ? record.details : [];
  const details: AgentResultDetail[] = [];
  for (const item of rawDetails.slice(0, 50)) {
    const detail = parseAgentResultDetail(item);
    if (detail !== null) {
      details.push(detail);
    }
  }
  return { title, status: status ?? 'completed', summary, details };
}

export function renderAgentResultCardHtml(input: unknown): string {
  const data = normalizeAgentResultInput(input);
  const details = data.details
    .map(
      (detail) =>
        `<div><dt>${escapeHtml(detail.label)}</dt><dd style="margin:0">${escapeHtml(detail.value)}</dd></div>`,
    )
    .join('');
  const detailsHtml = details.length === 0 ? '' : `<dl class="meta">${details}</dl>`;
  const body = [
    '<main class="card" id="harnesys-agent-result-root">',
    `<h1>${escapeHtml(data.title)}</h1>`,
    `<span class="badge">${escapeHtml(data.status)}</span>`,
    `<p style="margin-top:10px">${escapeHtml(data.summary)}</p>`,
    detailsHtml,
    '</main>',
  ].join('\n');
  return renderMcpAppDocument({
    title: data.title,
    data,
    bodyHtml: body,
    script: AGENT_RESULT_SCRIPT,
  });
}
