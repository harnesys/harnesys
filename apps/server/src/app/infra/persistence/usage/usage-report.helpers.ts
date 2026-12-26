import type { RawBuilder } from 'kysely';
import { sql } from 'kysely';
import {
  normalizeTimeZone,
  offsetModifierOf,
  zoneOffsetMinutes,
} from '../../../domain/usage/daily-budget.ts';
import type { UsageGroupBy, UsagePricingSource } from '../../../domain/usage/usage-port.ts';
import type { OrgSession } from '../persistence-provider.ts';

export interface ReportRange {
  from: string;
  to: string;
  timezone: string;
}

interface OffsetSegment {
  startIso: string;
  offsetMinutes: number;
}

export function keyExpressionOf(
  groupBy: Exclude<UsageGroupBy, 'issue' | 'run' | 'workflow'>,
  session: OrgSession,
  range: ReportRange,
): RawBuilder<string | null> {
  if (groupBy === 'agent') {
    return sql<string | null>`usage.agent_id`;
  }
  if (groupBy === 'model') {
    return sql<string | null>`usage.model`;
  }
  if (groupBy === 'thread') {
    return sql<string | null>`usage.thread_id`;
  }
  if (groupBy === 'purpose') {
    return sql<string | null>`usage.purpose`;
  }
  if (groupBy === 'kind') {
    return sql<string | null>`usage.kind`;
  }
  if (session.dialect === 'postgres') {
    const timezone = normalizeTimeZone(range.timezone);
    const local = sql`(usage.ts::timestamptz AT TIME ZONE ${sql.lit(timezone)})`;
    return sql<string>`to_char(${local}, ${sql.lit(postgresFormatOf(groupBy))})`;
  }
  const segments = offsetSegments(range);
  const formatted = segments.map(
    (segment) =>
      sql`strftime(${sql.lit(sqliteFormatOf(groupBy))}, usage.ts, ${sql.lit(offsetModifierOf(segment.offsetMinutes))})`,
  );
  let expression = formatted[formatted.length - 1] as RawBuilder<string>;
  for (let index = segments.length - 2; index >= 0; index -= 1) {
    const boundary = segments[index + 1]?.startIso ?? range.to;
    expression = sql`case when usage.ts < ${boundary} then ${formatted[index]} else ${expression} end`;
  }
  return expression;
}

export function agentListExpressionOf(session: OrgSession): RawBuilder<unknown> {
  return session.dialect === 'postgres'
    ? sql`string_agg(DISTINCT usage.agent_id, ',')`
    : sql`group_concat(DISTINCT usage.agent_id)`;
}

function offsetSegments(range: ReportRange): OffsetSegment[] {
  const timezone = normalizeTimeZone(range.timezone);
  const fromMs = Date.parse(range.from);
  const toMs = Date.parse(range.to);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs <= fromMs) {
    return [{ startIso: range.from, offsetMinutes: zoneOffsetMinutes(timezone, new Date()) }];
  }
  const segments: OffsetSegment[] = [
    { startIso: range.from, offsetMinutes: zoneOffsetMinutes(timezone, new Date(fromMs)) },
  ];
  let cursor = fromMs;
  let current = segments[0]?.offsetMinutes ?? 0;
  const stepMs = 6 * 60 * 60 * 1000;
  while (cursor < toMs) {
    const next = Math.min(cursor + stepMs, toMs);
    const nextOffset = zoneOffsetMinutes(timezone, new Date(next));
    if (nextOffset !== current) {
      let low = cursor;
      let high = next;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (zoneOffsetMinutes(timezone, new Date(middle)) === current) {
          low = middle;
        } else {
          high = middle;
        }
      }
      segments.push({ startIso: new Date(high).toISOString(), offsetMinutes: nextOffset });
      current = nextOffset;
    }
    cursor = next;
  }
  return segments;
}

function sqliteFormatOf(groupBy: UsageGroupBy): string {
  if (groupBy === 'hour') {
    return '%Y-%m-%d %H:00';
  }
  if (groupBy === 'minute') {
    return '%Y-%m-%d %H:%M';
  }
  return '%Y-%m-%d';
}

function postgresFormatOf(
  groupBy: Exclude<UsageGroupBy, 'agent' | 'model' | 'thread' | 'issue' | 'run' | 'workflow'>,
): string {
  if (groupBy === 'hour') {
    return 'YYYY-MM-DD HH24:00';
  }
  if (groupBy === 'minute') {
    return 'YYYY-MM-DD HH24:MI';
  }
  return 'YYYY-MM-DD';
}

export function searchPatternOf(q: string | undefined): string | null {
  const cleaned =
    q
      ?.trim()
      .toLowerCase()
      .replace(/[%_\\]/g, '') ?? '';
  return cleaned.length > 0 ? `%${cleaned}%` : null;
}

export function pricingSourceOf(value: string): UsagePricingSource {
  if (value === 'provider' || value === 'manual' || value === 'catalog' || value === 'mixed') {
    return value;
  }
  return 'none';
}
