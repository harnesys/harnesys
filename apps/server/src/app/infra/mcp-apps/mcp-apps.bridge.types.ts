export type McpAppRpcId = string | number;

export interface McpAppRequestMessage {
  jsonrpc: '2.0';
  id: McpAppRpcId;
  method: string;
  params?: unknown;
}

export interface McpAppNotificationMessage {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

export interface McpAppResponseSuccess {
  jsonrpc: '2.0';
  id: McpAppRpcId;
  result: unknown;
}

export interface McpAppResponseError {
  jsonrpc: '2.0';
  id: McpAppRpcId;
  error: { code: number; message: string; data?: unknown };
}

export interface McpAppInitializeParams {
  protocolVersion?: string;
  appCapabilities?: Record<string, unknown>;
  clientInfo?: { name?: string; version?: string };
}

export interface McpAppToolCallParams {
  name: string;
  arguments: Record<string, unknown>;
}

export interface McpAppContextParams {
  content?: unknown[];
  structuredContent?: Record<string, unknown>;
}

export interface McpAppChatMessageParams {
  role: 'user' | 'assistant';
  text: string;
}

export interface McpAppSizeParams {
  width: number;
  height: number;
}

export interface McpAppRpcFailure {
  code: number;
  message: string;
  data?: unknown;
}

export type McpAppInboundMessage =
  | { kind: 'request'; id: McpAppRpcId; method: 'ui/initialize'; params: McpAppInitializeParams }
  | { kind: 'request'; id: McpAppRpcId; method: 'tools/call'; params: McpAppToolCallParams }
  | { kind: 'request'; id: McpAppRpcId; method: 'resources/read'; params: { uri: string } }
  | {
      kind: 'request';
      id: McpAppRpcId;
      method: 'ui/update-model-context';
      params: McpAppContextParams;
    }
  | { kind: 'request'; id: McpAppRpcId; method: 'ui/message'; params: McpAppChatMessageParams }
  | { kind: 'request'; id: McpAppRpcId; method: 'ui/open-link'; params: { url: string } }
  | {
      kind: 'request';
      id: McpAppRpcId;
      method: 'ping';
      params: Record<string, never>;
    }
  | { kind: 'notification'; method: 'ui/notifications/initialized'; params: undefined }
  | { kind: 'notification'; method: 'ui/notifications/size-changed'; params: McpAppSizeParams }
  | {
      kind: 'notification';
      method: 'notifications/message';
      params: { level: string; data: unknown };
    }
  | { kind: 'response'; id: McpAppRpcId; ok: true; result: unknown }
  | { kind: 'response'; id: McpAppRpcId; ok: false; error: McpAppRpcFailure };

export const MCP_APP_RPC_ERRORS = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  forbidden: -32000,
} as const;

export interface McpAppContainerDimensions {
  width?: number;
  maxWidth?: number;
  height?: number;
  maxHeight?: number;
}

export interface McpAppHostContext {
  theme?: 'light' | 'dark';
  locale?: string;
  displayMode?: 'inline' | 'fullscreen' | 'pip';
  availableDisplayModes?: string[];
  containerDimensions?: McpAppContainerDimensions;
}

export interface McpAppInitializeResult {
  protocolVersion: string;
  hostCapabilities: Record<string, unknown>;
  hostInfo: { name: string; version: string };
  hostContext: McpAppHostContext;
}
