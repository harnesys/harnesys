import type { PgColumnMeta } from './org-postgres-catalog.ts';

export type SqliteBinding = string | number | null | Uint8Array;
export type PostgresBinding = string | number | bigint | boolean | Buffer | Date | null;

type Encoder = (value: unknown, column: PgColumnMeta) => SqliteBinding;
type Decoder = (value: unknown, column: PgColumnMeta) => PostgresBinding;

function booleanToSqlite(value: unknown, column: PgColumnMeta): SqliteBinding {
  if (typeof value !== 'boolean') {
    throw new TypeError(`column ${column.name} expected a boolean`);
  }
  return value ? 1 : 0;
}

function bytesToSqlite(value: unknown, column: PgColumnMeta): SqliteBinding {
  if (!(value instanceof Uint8Array)) {
    throw new TypeError(`column ${column.name} expected bytea bytes`);
  }
  return value;
}

function jsonToSqlite(value: unknown): SqliteBinding {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function timestampToSqlite(value: unknown, column: PgColumnMeta): SqliteBinding {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  throw new TypeError(`column ${column.name} expected a timestamp`);
}

function numberToSqlite(value: unknown, column: PgColumnMeta): SqliteBinding {
  if (typeof value === 'number' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  throw new TypeError(`column ${column.name} expected a number`);
}

function defaultToSqlite(value: unknown, column: PgColumnMeta): SqliteBinding {
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  throw new TypeError(`column ${column.name} has an unsupported Postgres value`);
}

const SQLITE_ENCODERS: Readonly<Record<string, Encoder>> = {
  boolean: booleanToSqlite,
  bytea: bytesToSqlite,
  json: jsonToSqlite,
  jsonb: jsonToSqlite,
  'timestamp with time zone': timestampToSqlite,
  'timestamp without time zone': timestampToSqlite,
  bigint: numberToSqlite,
  integer: numberToSqlite,
  smallint: numberToSqlite,
  numeric: numberToSqlite,
  'double precision': numberToSqlite,
  real: numberToSqlite,
};

function booleanToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (value === 0 || value === 1) {
      return value === 1;
    }
    throw new TypeError(`column ${column.name} expected a boolean`);
  }
  if (value === '1' || value === 'true') {
    return true;
  }
  if (value === '0' || value === 'false') {
    return false;
  }
  throw new TypeError(`column ${column.name} expected a boolean`);
}

function bytesToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (!(value instanceof Uint8Array)) {
    throw new TypeError(`column ${column.name} expected bytea bytes`);
  }
  return Buffer.from(value);
}

function jsonToPostgres(value: unknown): PostgresBinding {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function timestampToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === 'string') {
    return value;
  }
  throw new TypeError(`column ${column.name} expected a timestamp`);
}

function numberToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') {
    return value;
  }
  throw new TypeError(`column ${column.name} expected a number`);
}

function bigintToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(Math.trunc(value));
  }
  if (typeof value === 'string' && /^[+-]?\d+$/.test(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return String(Math.trunc(Number(value)));
  }
  throw new TypeError(`column ${column.name} expected an integer`);
}

function defaultToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value);
  }
  throw new TypeError(`column ${column.name} has an unsupported SQLite value`);
}

const POSTGRES_DECODERS: Readonly<Record<string, Decoder>> = {
  boolean: booleanToPostgres,
  bytea: bytesToPostgres,
  json: jsonToPostgres,
  jsonb: jsonToPostgres,
  'timestamp with time zone': timestampToPostgres,
  'timestamp without time zone': timestampToPostgres,
  bigint: bigintToPostgres,
  integer: numberToPostgres,
  smallint: numberToPostgres,
  numeric: numberToPostgres,
  'double precision': numberToPostgres,
  real: numberToPostgres,
};

export function postgresValueToSqlite(value: unknown, column: PgColumnMeta): SqliteBinding {
  if (value === null || value === undefined) {
    return null;
  }
  return (SQLITE_ENCODERS[column.dataType] ?? defaultToSqlite)(value, column);
}

export function sqliteValueToPostgres(value: unknown, column: PgColumnMeta): PostgresBinding {
  if (value === null || value === undefined) {
    return null;
  }
  return (POSTGRES_DECODERS[column.dataType] ?? defaultToPostgres)(value, column);
}
