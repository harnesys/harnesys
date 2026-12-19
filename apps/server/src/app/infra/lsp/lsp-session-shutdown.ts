export interface LspSessionShutdownArgs {
  shutdownTimeoutMs: number;
  request(method: string, params: unknown, timeoutMs?: number): Promise<unknown>;
  notify(message: object): void;
  kill(): void;
}

export async function shutdownLspSession(args: LspSessionShutdownArgs): Promise<void> {
  try {
    await args.request('shutdown', null, args.shutdownTimeoutMs);
    args.notify({ jsonrpc: '2.0', method: 'exit' });
  } catch {}
  try {
    args.kill();
  } catch {}
}
