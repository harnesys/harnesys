import type { RawBuilder } from 'kysely';
import { sql } from 'kysely';
import { offsetModifierOf, zoneOffsetMinutes } from '../../../domain/usage/daily-budget.ts';
import type { UsagePricingSource } from '../../../domain/usage/usage-port.ts';
import type { OrgSession } from '../persistence-provider.ts';

export type UsageGroupBy = 'day' | 'hour' | 'minute' | 'agent';

export interface ReportRangeOffset {
  modifier: string;
  minutes: number;
}

export function reportRangeOffset(timezone: string | undefined, from: string): ReportRangeOffset {
  const parsed = new Date(from);
  const instant = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const minutes = zoneOffsetMinutes(timezone ?? 'UTC', instant);
  return { modifier: offsetModifierOf(minutes), minutes };
}

export function keyExpressionOf(
  groupBy: UsageGroupBy,
  session: OrgSession,
  offset: ReportRangeOffset,
): RawBuilder<string | null> {
  if (groupBy === 'agent') {
    return sql<string | null>`usage.agent_id`;
  }
  if (session.dialect === 'postgres') {
    const shifted = sql`(usage.ts::timestamptz AT TIME ZONE 'UTC') + make_interval(mins => ${sql.lit(offset.minutes)})`;
    const format = postgresFormatOf(groupBy);
    return sql<string>`to_char(${shifted}, ${sql.lit(format)})`;
  }
  const format = sqliteFormatOf(groupBy);
  return sql<string>`strftime(${sql.lit(format)}, usage.ts, ${sql.lit(offset.modifier)})`;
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

function postgresFormatOf(groupBy: UsageGroupBy): string {
  if (groupBy === 'hour') {
    return 'YYYY-MM-DD HH24:00';
  }
  if (groupBy === 'minute') {
    return 'YYYY-MM-DD HH24:MI';
  }
  return 'YYYY-MM-DD';
}

export function pricingSourceOf(value: string): UsagePricingSource {
  if (value === 'provider' || value === 'manual' || value === 'catalog') {
    return value;
  }
  return 'none';
}
