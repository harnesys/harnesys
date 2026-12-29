import type { AddonContext, RouteHandler } from '@harnesys/sdk';
import { GMAIL_API, gmailJson } from './gmail-client.ts';

interface LabelsWire {
  labels?: Array<{ id?: string; name?: string }>;
}

export interface GmailLabelOptionRow {
  value: string;
  label: string;
  group: string;
}

/**
 * Label options for the add-on config checklist: one row per Gmail label of
 * every bound account, grouped by account. A value is `accountId:labelId` so
 * the blocklist stays per account even when label names repeat.
 */
export const gmailLabelOptions: RouteHandler = async (_request, ctx: AddonContext) => {
  const accounts = await ctx.accounts.list('google');
  const rows: GmailLabelOptionRow[] = [];
  for (const account of accounts) {
    try {
      const wire = await gmailJson<LabelsWire>(ctx, {
        accountId: account.accountId,
        url: `${GMAIL_API}/labels`,
      });
      const group = account.externalAccountId || account.label || account.accountId;
      for (const label of wire.labels ?? []) {
        if (
          typeof label.id !== 'string' ||
          label.id === '' ||
          typeof label.name !== 'string' ||
          label.name === ''
        ) {
          continue;
        }
        rows.push({
          value: `${account.accountId}:${label.id}`,
          label: label.name,
          group,
        });
      }
    } catch (error) {
      await ctx.log.warn('gmail labels unavailable for account', {
        accountId: account.accountId,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  rows.sort(
    (left, right) => left.group.localeCompare(right.group) || left.label.localeCompare(right.label),
  );
  return { status: 200, body: { rows } } satisfies {
    status: number;
    body: { rows: GmailLabelOptionRow[] };
  };
};
