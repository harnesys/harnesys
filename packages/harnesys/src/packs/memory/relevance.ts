import { firstLineOf } from './summary.ts';

export interface ScoredFact {
  importance: number;
  updatedAt: string;
  accessCount: number;
}

const MS_PER_DAY = 86_400_000;

export function relevanceScore(fact: ScoredFact, nowMs: number, halfLifeDays: number): number {
  const parsed = Date.parse(fact.updatedAt);
  const ageDays = Number.isNaN(parsed) ? 0 : Math.max(0, (nowMs - parsed) / MS_PER_DAY);
  return fact.importance * 0.5 ** (ageDays / halfLifeDays) * (1 + Math.log(1 + fact.accessCount));
}

export interface FactIndexRecord {
  id: string;
  key?: string;
  text: string;
  updatedAt: string;
  accessCount?: number;
}

export function formatFactIndexLine(record: FactIndexRecord, clipChars: number): string {
  const label = record.key === undefined || record.key === '' ? `#${record.id}` : record.key;
  const text = firstLineOf(record.text, clipChars);
  const date = shortDate(record.updatedAt);
  const accesses = Math.max(0, Math.trunc(record.accessCount ?? 0));
  const meta = date === '' ? `accesses ${accesses}` : `updated ${date}, accesses ${accesses}`;
  return text === '' ? `- ${label} [${meta}]` : `- ${label}: ${text} [${meta}]`;
}

function shortDate(value: string): string {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return '';
  }
  const date = new Date(parsed);
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${day}.${month}`;
}
