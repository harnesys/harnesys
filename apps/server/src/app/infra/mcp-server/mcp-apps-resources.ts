import {
  createHarnesysMcpAppsRegistry,
  HARNESYS_AGENT_RESULT_URI,
  HARNESYS_APPROVAL_ASK_URI,
} from '../mcp-apps/index.ts';
import type { McpResourceProvider } from './mcp-resources.ts';

function defaultAppData(uri: string): unknown {
  if (uri === HARNESYS_APPROVAL_ASK_URI) {
    return {
      approvalId: 'preview',
      question: 'Approve this action?',
      options: [
        { id: 'allow', label: 'Allow' },
        { id: 'deny', label: 'Deny' },
      ],
      allowFreeText: true,
    };
  }
  if (uri === HARNESYS_AGENT_RESULT_URI) {
    return {
      title: 'Agent result',
      status: 'completed',
      summary: 'Result rendered by Harnesys.',
      details: [],
    };
  }
  return {};
}

/** Exposes Harnesys MCP Apps (approval form, agent result card) as ui:// resources. */
export function createHarnesysMcpAppsResourceProvider(): McpResourceProvider {
  const apps = createHarnesysMcpAppsRegistry();
  return {
    list: () =>
      apps.list().map((descriptor) => ({
        uri: descriptor.uri,
        name: descriptor.name,
        ...(descriptor.title === undefined ? {} : { title: descriptor.title }),
        ...(descriptor.description === undefined ? {} : { description: descriptor.description }),
        mimeType: descriptor.mimeType,
        ...(descriptor._meta === undefined ? {} : { _meta: descriptor._meta }),
      })),
    read: (_scope, uri) => {
      if (apps.get(uri) === undefined) {
        return null;
      }
      return apps.readResult(uri, defaultAppData(uri));
    },
  };
}
