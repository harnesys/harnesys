export interface McpStdioBridgeOutput {
  write(chunk: string | Uint8Array): unknown;
}

export type McpFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface McpStdioBridgeOptions {
  url: string;
  token: string;
  fetchImpl?: McpFetchLike;
  input?: AsyncIterable<string | Uint8Array>;
  output?: McpStdioBridgeOutput;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface McpStdioBridgeCliArgs {
  url: string;
  token: string;
}

function errorJson(message: string, code = -32603): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: null,
    error: { code, message },
  });
}

function bridgeHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
    ...(extra ?? {}),
  };
}

async function forwardLine(input: {
  line: string;
  url: string;
  token: string;
  fetchImpl: McpFetchLike;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<string | null> {
  let response: Response;
  try {
    response = await input.fetchImpl(input.url, {
      method: 'POST',
      headers: bridgeHeaders(input.token, input.headers),
      body: input.line,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MCP bridge request failed';
    return errorJson(message);
  }
  if (response.status === 202 || response.status === 204) {
    return null;
  }
  const text = await response.text();
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return response.ok ? null : errorJson(`MCP endpoint returned HTTP ${response.status}`, -32000);
  }
  return trimmed;
}

export async function runMcpStdioBridge(options: McpStdioBridgeOptions): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const output = options.output ?? process.stdout;
  const input = options.input ?? process.stdin;
  const decoder = new TextDecoder();
  let buffer = '';

  const processLine = async (rawLine: string): Promise<void> => {
    const line = rawLine.trim();
    if (line.length === 0) {
      return;
    }
    const response = await forwardLine({
      line,
      url: options.url,
      token: options.token,
      fetchImpl,
      ...(options.headers === undefined ? {} : { headers: options.headers }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (response !== null) {
      output.write(`${response}\n`);
    }
  };

  for await (const chunk of input) {
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      await processLine(line);
      newline = buffer.indexOf('\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim().length > 0) {
    await processLine(buffer);
  }
}

function argValue(argv: readonly string[], name: string): string | undefined {
  const flag = `--${name}`;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === flag) {
      return argv[index + 1];
    }
    if (arg === undefined) {
      continue;
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

export function parseMcpStdioBridgeArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): McpStdioBridgeCliArgs | null {
  const url = argValue(argv, 'url') ?? env['HARNESYS_MCP_URL'];
  const token = argValue(argv, 'token') ?? env['HARNESYS_MCP_TOKEN'];
  if (url === undefined || url.length === 0 || token === undefined || token.length === 0) {
    return null;
  }
  return { url, token };
}

export async function runMcpStdioBridgeMain(
  argv: readonly string[] = process.argv.slice(2),
): Promise<number> {
  const args = parseMcpStdioBridgeArgs(argv);
  if (args === null) {
    process.stderr.write(
      'usage: harnesys-mcp-stdio --url <mcp-url> --token <hmt_token> (or HARNESYS_MCP_URL/HARNESYS_MCP_TOKEN)\n',
    );
    return 2;
  }
  try {
    await runMcpStdioBridge(args);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`mcp stdio bridge failed: ${message}\n`);
    return 1;
  }
}

if (import.meta.main) {
  void runMcpStdioBridgeMain().then((code) => {
    process.exitCode = code;
  });
}
