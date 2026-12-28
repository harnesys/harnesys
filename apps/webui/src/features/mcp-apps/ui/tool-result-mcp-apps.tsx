import { useMemo } from 'react';
import { type InlineMcpApp, parseToolOutputPayload } from '../model/mcp-app-inline';
import { McpAppFrame } from './mcp-app-frame';

function asInputRecord(input: unknown): Record<string, unknown> | undefined {
  const parsed = parseToolOutputPayload(input);
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return undefined;
}

export interface ToolResultMcpAppsProps {
  apps: InlineMcpApp[];
  output: unknown;
  toolInput?: unknown;
}

export function ToolResultMcpApps({ apps, output, toolInput }: ToolResultMcpAppsProps) {
  const payload = useMemo(() => parseToolOutputPayload(output), [output]);
  const input = useMemo(() => asInputRecord(toolInput), [toolInput]);
  if (apps.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2 pb-1" data-testid="tool-result-mcp-apps">
      {apps.map((app) => (
        <McpAppFrame
          key={app.uri}
          html={app.html}
          title={app.title ?? app.name ?? 'MCP App'}
          csp={app.csp}
          toolInput={input}
          toolResult={payload}
          onToolCall={(name, args) => {
            // biome-ignore lint/suspicious/noConsole: surface unwired app tool calls in devtools
            console.warn('MCP App tool call is not wired in this view', { name, args });
            throw new Error(`Tool calls from MCP Apps are not available: ${name}`);
          }}
        />
      ))}
    </div>
  );
}
