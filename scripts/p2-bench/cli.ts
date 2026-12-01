import { AGENT_CHOICES } from './config.ts';
import type { BenchOptions } from './types.ts';

function positiveNumber(raw: string, name: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`invalid ${name}: ${raw}`);
  }
  return value;
}

function positiveInteger(raw: string, name: string): number {
  const value = positiveNumber(raw, name);
  if (!Number.isInteger(value)) {
    throw new Error(`invalid ${name}: ${raw}`);
  }
  return value;
}

export function parseArgs(argv: string[]): BenchOptions {
  const known = new Set(['minutes', 'agents', 'out']);
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const token = argv[index] ?? '';
    if (!token.startsWith('--')) {
      throw new Error(`unexpected argument: ${token}`);
    }
    const key = token.slice(2);
    if (!known.has(key)) {
      throw new Error(`unknown flag: ${token}`);
    }
    const value = argv[index + 1];
    if (value === undefined) {
      throw new Error(`missing value for ${token}`);
    }
    values.set(key, value);
  }
  const minutes = positiveNumber(values.get('minutes') ?? '1', 'minutes');
  const agents = positiveInteger(values.get('agents') ?? '10', 'agents');
  if (!(AGENT_CHOICES as readonly number[]).includes(agents)) {
    throw new Error(`invalid agents: ${agents}; expected ${AGENT_CHOICES.join('/')}`);
  }
  const out = values.get('out');
  return { minutes, agents, ...(out === undefined ? {} : { out }) };
}
