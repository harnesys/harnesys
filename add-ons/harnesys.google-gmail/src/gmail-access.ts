import { type AddonContext, AddonError } from '@harnesys/sdk';
import { parseList } from './gmail-filter.ts';
import { type GmailMessageWire, messageSummaryOf } from './gmail-message.ts';

export const ACCESS_POLICY_KEYS = [
  'blocked_accounts',
  'blocked_labels',
  'blocked_senders',
  'blocked_terms',
];

const CONNECTION = 'google';

interface SenderRule {
  kind: 'address' | 'domain';
  value: string;
}

export interface GmailAccessPolicy {
  blockedAccounts: Set<string>;
  blockedLabels: Map<string, Set<string>>;
  blockedSenders: SenderRule[];
  blockedTerms: string[];
}

export interface GmailAccessContext {
  policy: GmailAccessPolicy;
  accountId: string | undefined;
}

export interface GmailPolicyMessage {
  labelIds?: readonly string[];
  from: string;
  subject: string;
  snippet: string;
  body?: string;
}

function entriesOf(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => entriesOf(entry));
  }
  return parseList(value);
}

export function parseAccessPolicy(config: Record<string, unknown>): GmailAccessPolicy {
  const blockedAccounts = new Set(entriesOf(config.blocked_accounts));
  const blockedLabels = new Map<string, Set<string>>();
  for (const entry of entriesOf(config.blocked_labels)) {
    const separator = entry.indexOf(':');
    if (separator <= 0 || separator === entry.length - 1) {
      continue;
    }
    const accountId = entry.slice(0, separator);
    const labelId = entry.slice(separator + 1);
    const labels = blockedLabels.get(accountId) ?? new Set<string>();
    labels.add(labelId);
    blockedLabels.set(accountId, labels);
  }
  const blockedSenders: SenderRule[] = [];
  for (const entry of entriesOf(config.blocked_senders)) {
    const rule = senderRuleOf(entry);
    if (rule !== null) {
      blockedSenders.push(rule);
    }
  }
  const blockedTerms = entriesOf(config.blocked_terms).map((term) => term.toLowerCase());
  return { blockedAccounts, blockedLabels, blockedSenders, blockedTerms };
}

function senderRuleOf(entry: string): SenderRule | null {
  const raw = entry.trim().toLowerCase();
  if (raw === '') {
    return null;
  }
  if (raw.startsWith('@')) {
    const domain = raw.slice(1);
    return domain === '' ? null : { kind: 'domain', value: domain };
  }
  return raw.includes('@') ? { kind: 'address', value: raw } : { kind: 'domain', value: raw };
}

export async function policyOf(ctx: AddonContext): Promise<GmailAccessPolicy> {
  return parseAccessPolicy(await ctx.config.get(ACCESS_POLICY_KEYS));
}

export async function accessContextOf(
  ctx: AddonContext,
  requestedAccountId: string | undefined,
): Promise<GmailAccessContext> {
  const policy = await policyOf(ctx);
  if (requestedAccountId !== undefined) {
    if (policy.blockedAccounts.has(requestedAccountId)) {
      throw blockedError();
    }
    return { policy, accountId: requestedAccountId };
  }
  if (policy.blockedAccounts.size === 0 && policy.blockedLabels.size === 0) {
    return { policy, accountId: undefined };
  }
  const accounts = await ctx.accounts.list(CONNECTION);
  if (accounts.length === 1) {
    const only = accounts[0]?.accountId;
    if (only !== undefined && policy.blockedAccounts.has(only)) {
      throw blockedError();
    }
    return { policy, accountId: only };
  }
  return { policy, accountId: undefined };
}

export function blockedError(): AddonError {
  return new AddonError('permission_denied', {
    detail: 'blocked by the Gmail access filters configured for this add-on',
  });
}

export function hasBlockedLabels(
  policy: GmailAccessPolicy,
  accountId: string | undefined,
): boolean {
  return accountId !== undefined && (policy.blockedLabels.get(accountId)?.size ?? 0) > 0;
}

export function messageBlocked(
  policy: GmailAccessPolicy,
  accountId: string | undefined,
  message: GmailPolicyMessage,
): boolean {
  if (accountId !== undefined) {
    const labels = policy.blockedLabels.get(accountId);
    if (labels !== undefined && labels.size > 0) {
      for (const id of message.labelIds ?? []) {
        if (labels.has(id)) {
          return true;
        }
      }
    }
  }
  if (senderBlocked(policy.blockedSenders, message.from)) {
    return true;
  }
  const text = `${message.subject} ${message.from} ${message.snippet} ${message.body ?? ''}`;
  return matchesTerms(policy.blockedTerms, text);
}

export function wireBlocked(
  policy: GmailAccessPolicy,
  accountId: string | undefined,
  wire: GmailMessageWire,
): boolean {
  const summary = messageSummaryOf(wire);
  return messageBlocked(policy, accountId, {
    labelIds: wire.labelIds,
    from: summary.from,
    subject: summary.subject,
    snippet: summary.snippet,
    body: summary.body,
  });
}

function senderBlocked(rules: readonly SenderRule[], fromHeader: string): boolean {
  if (rules.length === 0 || fromHeader === '') {
    return false;
  }
  const address = senderAddressOf(fromHeader);
  if (address === '') {
    return false;
  }
  const domain = address.slice(address.lastIndexOf('@') + 1);
  for (const rule of rules) {
    if (rule.kind === 'address') {
      if (address === rule.value) {
        return true;
      }
    } else if (domain === rule.value || domain.endsWith(`.${rule.value}`)) {
      return true;
    }
  }
  return false;
}

function senderAddressOf(fromHeader: string): string {
  const angle = /<([^<>]+)>/.exec(fromHeader);
  const raw = angle?.[1] ?? fromHeader;
  const match = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+/.exec(raw);
  return (match?.[0] ?? '').toLowerCase();
}

function matchesTerms(terms: readonly string[], text: string): boolean {
  if (terms.length === 0) {
    return false;
  }
  const haystack = text.toLowerCase();
  return terms.some((term) => term !== '' && haystack.includes(term));
}

export function withAccessExclusions(query: string, policy: GmailAccessPolicy): string {
  const exclusions = queryExclusionsOf(policy);
  return [query.trim(), exclusions].filter((part) => part.length > 0).join(' ');
}

export function queryExclusionsOf(policy: GmailAccessPolicy): string {
  const parts: string[] = [];
  for (const rule of policy.blockedSenders) {
    const token = rule.value.replace(/[^A-Za-z0-9@._%+-]/g, '');
    if (token !== '') {
      parts.push(`-from:${token}`);
    }
  }
  for (const term of policy.blockedTerms) {
    const cleaned = term.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleaned === '') {
      continue;
    }
    const quoted = /[^A-Za-z0-9]/.test(cleaned) ? `"${cleaned}"` : cleaned;
    parts.push(`-${quoted}`);
  }
  return parts.join(' ');
}
