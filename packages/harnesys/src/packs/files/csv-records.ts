import { yieldToEventLoop } from '../../adapters/actions/event-loop.ts';

export const LARGE_CSV_CHARS = 256 * 1024;

interface CsvState {
  records: string[][];
  record: string[];
  field: string;
  quoted: boolean;
  delimiter: string;
}

function endField(state: CsvState): void {
  state.record.push(state.field);
  state.field = '';
}

function endRecord(state: CsvState): void {
  endField(state);
  state.records.push(state.record);
  state.record = [];
}

function advanceQuoted(text: string, index: number, state: CsvState): number {
  const char = text[index] ?? '';
  if (char !== '"') {
    state.field += char;
    return 1;
  }
  if (text[index + 1] === '"') {
    state.field += '"';
    return 2;
  }
  state.quoted = false;
  return 1;
}

function advancePlain(text: string, index: number, state: CsvState): number {
  const char = text[index] ?? '';
  if (char === '"' && state.field.length === 0) {
    state.quoted = true;
    return 1;
  }
  if (char === state.delimiter) {
    endField(state);
    return 1;
  }
  if (char === '\r' && text[index + 1] === '\n') {
    endRecord(state);
    return 2;
  }
  if (char === '\n' || char === '\r') {
    endRecord(state);
    return 1;
  }
  state.field += char;
  return 1;
}

function firstRecordText(text: string): string {
  let quoted = false;
  let index = 0;
  while (index < text.length) {
    const char = text[index] ?? '';
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        index += 2;
        continue;
      }
      quoted = !quoted;
      index += 1;
      continue;
    }
    if (!quoted && (char === '\n' || char === '\r')) {
      return text.slice(0, index);
    }
    index += 1;
  }
  return text;
}

function countDelimiter(line: string, delimiter: string): number {
  let quoted = false;
  let count = 0;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? '';
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (!quoted && char === delimiter) {
      count += 1;
    }
  }
  return count;
}

function detectDelimiter(text: string): string {
  const header = firstRecordText(text);
  const counts = [',', ';', '\t'].map(
    (delimiter) => [delimiter, countDelimiter(header, delimiter)] as const,
  );
  return counts.reduce((best, current) => (current[1] > best[1] ? current : best))[0];
}

export async function parseCsvRecords(text: string): Promise<string[][]> {
  const state: CsvState = {
    records: [],
    record: [],
    field: '',
    quoted: false,
    delimiter: detectDelimiter(text),
  };
  let index = 0;
  let steps = 0;
  while (index < text.length) {
    steps += 1;
    if (steps % 2048 === 0) {
      await yieldToEventLoop();
    }
    index += state.quoted ? advanceQuoted(text, index, state) : advancePlain(text, index, state);
  }
  if (state.field.length > 0 || state.record.length > 0) {
    endRecord(state);
  }
  return state.records.filter(
    (entry) => entry.length > 0 && !(entry.length === 1 && entry[0] === ''),
  );
}

function uniqueHeaders(header: readonly string[]): string[] {
  const used = new Map<string, number>();
  return header.map((raw) => {
    const base = raw.length === 0 ? '__EMPTY' : raw;
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    return seen === 0 ? base : `${base}_${seen}`;
  });
}

export async function largeCsvRows(text: string): Promise<Record<string, unknown>[]> {
  const records = await parseCsvRecords(text);
  const [header = [], ...body] = records;
  if (header.length === 0 || body.length === 0) {
    throw new Error('CSV contains no data.');
  }
  const columns = uniqueHeaders(header);
  const rows: Record<string, unknown>[] = [];
  for (let index = 0; index < body.length; index += 1) {
    if (index > 0 && index % 256 === 0) {
      await yieldToEventLoop();
    }
    const record = body[index] ?? [];
    const row: Record<string, unknown> = {};
    for (let column = 0; column < columns.length; column += 1) {
      row[columns[column] ?? `column_${column + 1}`] = record[column] ?? '';
    }
    rows.push(row);
  }
  return rows;
}
