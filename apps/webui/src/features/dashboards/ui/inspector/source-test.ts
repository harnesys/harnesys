import type { WidgetSource } from '@harnesys/contracts';
import { testWidgetSource } from '@/shared/api/dashboards';
import { orgApiRequest } from '../../render/data/source-client';
import { queryRoots, resolveQuery } from '../../render/data/source-signature';
import { evaluateExpr } from '../../render/engine/expr-eval';

export interface TestOutcome {
  ok: boolean;
  text: string;
}

/**
 * orgApi sources are fetched natively by the client (same session as the
 * app); external ones must go through the server invoke/proxy endpoint,
 * which resolves vault refs and enforces the egress guard.
 */
export async function runSourceTest(
  orgId: string,
  source: WidgetSource,
  state: Record<string, unknown> = {},
): Promise<TestOutcome> {
  if (source.kind === 'orgApi') {
    const roots = queryRoots(orgId, () => state, Date.now());
    const json = await orgApiRequest({
      orgId,
      path: source.path,
      method: source.method,
      query: resolveQuery(source.query, roots),
      body: source.body === undefined ? undefined : evaluateExpr(source.body, roots),
    });
    return { ok: true, text: summarize(json) };
  }
  const outcome = await testWidgetSource(orgId, source);
  return {
    ok: outcome.ok,
    text: outcome.ok
      ? summarize(outcome.json)
      : `${outcome.error ?? 'Request failed'}${outcome.status ? ` (HTTP ${outcome.status})` : ''}`,
  };
}

/** Keep previews small: arrays collapse to their first row plus a count. */
function summarize(json: unknown): string {
  if (Array.isArray(json)) {
    return JSON.stringify({ count: json.length, first: json[0] ?? null }, null, 2);
  }
  if (isItemsEnvelope(json)) {
    const items = json.items;
    return JSON.stringify(
      { ...json, items: [items[0] ?? null, `...${items.length} rows`] },
      null,
      2,
    );
  }
  return JSON.stringify(json, null, 2) ?? 'null';
}

interface ItemsEnvelope {
  items: unknown[];
  [key: string]: unknown;
}

function isItemsEnvelope(json: unknown): json is ItemsEnvelope {
  return (
    json !== null &&
    typeof json === 'object' &&
    !Array.isArray(json) &&
    Array.isArray((json as { items?: unknown }).items)
  );
}
