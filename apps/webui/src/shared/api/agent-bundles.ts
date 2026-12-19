import type {
  AgentBundle,
  AgentBundleAnalysis,
  ImportAgentBundleBody,
  ImportAgentBundleResponse,
} from '@harnesys/contracts';
import { downloadJson } from '@/shared/lib/download-json';
import { apiJson } from './client';

function bundlesBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/agent-bundles`;
}

export function exportAgentBundle(orgId: string, agentId: string): Promise<AgentBundle> {
  return apiJson<AgentBundle>(
    `/api/orgs/${encodeURIComponent(orgId)}/agents/${encodeURIComponent(agentId)}/bundle`,
  );
}

export async function downloadAgentBundle(orgId: string, agentId: string): Promise<string> {
  const bundle = await exportAgentBundle(orgId, agentId);
  downloadJson(`${slugOf(bundle.agent.name)}.agent.json`, bundle);
  return bundle.agent.name;
}

export function analyzeAgentBundle(
  orgId: string,
  bundle: AgentBundle,
): Promise<AgentBundleAnalysis> {
  return apiJson<AgentBundleAnalysis>(`${bundlesBase(orgId)}/analyze`, {
    method: 'POST',
    body: JSON.stringify({ bundle }),
  });
}

export function importAgentBundle(
  orgId: string,
  body: ImportAgentBundleBody,
): Promise<ImportAgentBundleResponse> {
  return apiJson<ImportAgentBundleResponse>(`${bundlesBase(orgId)}/import`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function slugOf(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'agent';
}
