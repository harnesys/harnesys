import { createRequire } from 'node:module';
import type { AppConfig } from '../../apps/server/src/config.schema.ts';
import { AppConfigSchema } from '../../apps/server/src/config.schema.ts';
import { ADMIN_APPLICATION_NAME } from './config.ts';

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;
const serverRequire = createRequire(new URL('../../apps/server/package.json', import.meta.url));

export interface PgResult<Row> {
  rows: Row[];
}

export interface PgClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query<Row>(text: string, values?: unknown[]): Promise<PgResult<Row>>;
}

interface PgClientConfig {
  connectionString: string;
  application_name: string;
}

interface PgModule {
  Client: new (config: PgClientConfig) => PgClient;
}

const pg = serverRequire('pg') as PgModule;

export function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim() ?? '';
  if (!/^postgres(ql)?:\/\//.test(url)) {
    throw new Error('p3-bench needs DATABASE_URL with a postgres:// or postgresql:// URL');
  }
  return url;
}

export function disposableDatabaseName(agents: number): string {
  return `harnesys_p3_bench_${agents}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}

export function withDatabaseName(url: string, name: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

export function databaseLabel(url: string): string {
  const parsed = new URL(url);
  const port = parsed.port === '' ? '5432' : parsed.port;
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  return `${parsed.hostname}:${port}/${database}`;
}

export function benchConfig(databaseUrl: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'p3-bench', version: '0.0.0' },
    storage: { mode: '', databaseUrl },
  });
}

export async function openClient(url: string, applicationName: string): Promise<PgClient> {
  const client = new pg.Client({ connectionString: url, application_name: applicationName });
  await client.connect();
  return client;
}

export async function createDisposableDatabase(baseUrl: string, name: string): Promise<void> {
  assertIdentifier(name);
  const client = await openClient(baseUrl, ADMIN_APPLICATION_NAME);
  try {
    await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

export async function dropDisposableDatabase(baseUrl: string, name: string): Promise<void> {
  assertIdentifier(name);
  const client = await openClient(baseUrl, ADMIN_APPLICATION_NAME);
  try {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await client.end();
  }
}

function assertIdentifier(name: string): void {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`refusing to use unsafe database identifier: ${name}`);
  }
}
