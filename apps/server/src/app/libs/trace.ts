import type { Logger } from '@harnesys/brix';

let sink: Logger | undefined;

export function setTraceSink(logger: Logger | undefined): void {
  sink = logger;
}

export function traceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.SERVER_TRACE?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export function trace(scope: string, message: string, fields: Record<string, unknown> = {}): void {
  if (!traceEnabled() || sink === undefined) {
    return;
  }
  sink.info({ ...fields, trace: true, scope }, message);
}
