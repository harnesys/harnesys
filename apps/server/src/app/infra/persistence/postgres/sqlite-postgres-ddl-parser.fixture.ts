export interface UniqueKeySpec {
  readonly table: string;
  readonly columns: string;
  readonly where: string | null;
  readonly name: string;
}

export interface IndexSpec extends UniqueKeySpec {
  readonly unique: boolean;
}

export interface SchemaSnapshot {
  readonly tables: ReadonlyMap<string, ReadonlySet<string>>;
  readonly uniqueKeys: readonly UniqueKeySpec[];
  readonly indexes: ReadonlyMap<string, IndexSpec>;
}

const CREATE_TABLE_RE =
  /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+"?([a-z0-9_]+)"?\s*\(([\s\S]*)\)\s*;?\s*$/i;
const DROP_TABLE_RE = /^DROP\s+TABLE(?:\s+IF\s+EXISTS)?\s+"?([a-z0-9_]+)"?/i;
const ADD_COLUMN_RE =
  /ALTER\s+TABLE\s+"?([a-z0-9_]+)"?\s+ADD\s+COLUMN(?:\s+IF\s+NOT\s+EXISTS)?\s+"?([a-z0-9_]+)"?/gi;
const DROP_COLUMN_RE =
  /ALTER\s+TABLE\s+"?([a-z0-9_]+)"?\s+DROP\s+COLUMN(?:\s+IF\s+EXISTS)?\s+"?([a-z0-9_]+)"?/gi;
const DROP_INDEX_RE = /^DROP\s+INDEX(?:\s+IF\s+EXISTS)?\s+"?([a-z0-9_]+)"?/i;
export const CREATE_INDEX_RE =
  /^\s*CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z0-9_]+)"?\s+ON\s+"?([a-z0-9_]+)"?\s*(?:USING\s+[a-z0-9_]+\s*)?\(([\s\S]+?)\)\s*(?:WHERE\s+([\s\S]+?))?\s*;?\s*$/i;
const INLINE_UNIQUE_RE =
  /^(?:CONSTRAINT\s+"?[a-z0-9_]+"?\s+)?(PRIMARY\s+KEY|UNIQUE)\s*\(([^)]+)\)/i;
const SKIP_LINE_RE = /^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|REFERENCES|CHECK|ON\s|\)|')/i;
const RESERVED_WORD_RE =
  /^(AND|OR|IN|NOT|NULL|DEFAULT|PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK|REFERENCES|GENERATED|ALWAYS|AS|STORED)$/i;

export function normalizeExpr(raw: string): string {
  return raw.replaceAll('"', '').replace(/\s+/g, '').toLowerCase();
}

export function normalizeWhere(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }
  const compact = raw
    .replaceAll('"', '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/;$/, '')
    .toLowerCase();
  if (compact === 'is_primary = 1') {
    return 'is_primary';
  }
  return compact.length > 0 ? compact : null;
}

export function parsePostgresStatements(statements: readonly string[]): SchemaSnapshot {
  const tables = new Map<string, Set<string>>();
  const indexes = new Map<string, IndexSpec>();
  const inlineUniques: UniqueKeySpec[] = [];

  for (const raw of statements) {
    const stmt = raw.trim();
    if (
      handleCreateTable(stmt, tables, inlineUniques) ||
      handleDropStatement(stmt, tables, indexes)
    ) {
      continue;
    }
    handleAlterColumns(stmt, tables);
    handleCreateIndex(stmt, indexes);
  }

  const uniqueKeys: UniqueKeySpec[] = [
    ...inlineUniques.filter((entry) => tables.has(entry.table)),
    ...[...indexes.values()].filter((entry) => entry.unique && tables.has(entry.table)),
  ];
  return { tables, uniqueKeys, indexes };
}

function handleCreateTable(
  stmt: string,
  tables: Map<string, Set<string>>,
  inlineUniques: UniqueKeySpec[],
): boolean {
  const match = CREATE_TABLE_RE.exec(stmt);
  if (match === null) {
    return false;
  }
  const table = match[1] ?? '';
  const columns = tables.get(table) ?? new Set<string>();
  for (const rawLine of (match[2] ?? '').split('\n')) {
    parseTableBodyLine(table, rawLine.trim(), columns, inlineUniques);
  }
  tables.set(table, columns);
  return true;
}

function parseTableBodyLine(
  table: string,
  line: string,
  columns: Set<string>,
  inlineUniques: UniqueKeySpec[],
): void {
  if (line.length === 0) {
    return;
  }
  const inlineMatch = INLINE_UNIQUE_RE.exec(line);
  if (inlineMatch !== null) {
    const kind = inlineMatch[1]?.toLowerCase().replace(/\s+/g, '_') ?? 'unique';
    inlineUniques.push({
      name: `${table}_inline_${kind}`,
      table,
      columns: normalizeExpr(inlineMatch[2] ?? ''),
      where: null,
    });
    return;
  }
  if (SKIP_LINE_RE.test(line)) {
    return;
  }
  const rawCol = line.split(/\s+/)[0]?.replaceAll('"', '').replace(/,$/, '') ?? '';
  if (!/^[a-z_][a-z0-9_]*$/i.test(rawCol) || RESERVED_WORD_RE.test(rawCol)) {
    return;
  }
  columns.add(rawCol);
  if (/\bPRIMARY\s+KEY\b|\bUNIQUE\b/i.test(line)) {
    inlineUniques.push({
      name: `${table}_${rawCol}_inline`,
      table,
      columns: rawCol.toLowerCase(),
      where: null,
    });
  }
}

function handleDropStatement(
  stmt: string,
  tables: Map<string, Set<string>>,
  indexes: Map<string, IndexSpec>,
): boolean {
  const dropTable = DROP_TABLE_RE.exec(stmt);
  if (dropTable !== null) {
    const table = dropTable[1] ?? '';
    tables.delete(table);
    for (const [name, entry] of [...indexes.entries()]) {
      if (entry.table === table) {
        indexes.delete(name);
      }
    }
    return true;
  }
  const dropIndex = DROP_INDEX_RE.exec(stmt);
  if (dropIndex !== null) {
    indexes.delete(dropIndex[1] ?? '');
    return true;
  }
  return false;
}

function handleAlterColumns(stmt: string, tables: Map<string, Set<string>>): void {
  for (const match of stmt.matchAll(ADD_COLUMN_RE)) {
    const [table, column] = [match[1], match[2]];
    if (table !== undefined && column !== undefined) {
      const set = tables.get(table) ?? new Set<string>();
      set.add(column);
      tables.set(table, set);
    }
  }
  for (const match of stmt.matchAll(DROP_COLUMN_RE)) {
    if (match[1] !== undefined && match[2] !== undefined) {
      tables.get(match[1])?.delete(match[2]);
    }
  }
}

function handleCreateIndex(stmt: string, indexes: Map<string, IndexSpec>): void {
  const match = CREATE_INDEX_RE.exec(stmt);
  if (match === null) {
    return;
  }
  const name = match[2] ?? '';
  indexes.set(name, {
    name,
    table: match[3] ?? '',
    unique: match[1] !== undefined,
    columns: normalizeExpr(match[4] ?? ''),
    where: normalizeWhere(match[5]),
  });
}
