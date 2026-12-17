import type { AgentCapabilitiesView, AgentPublic, EvalVariantView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { orgAgentCapabilitiesQuery } from '@/shared/api/org-capabilities';
import { orgModePresetsQuery } from '@/shared/api/org-mode-presets';

function toolsTextFromView(view: AgentCapabilitiesView | undefined): string {
  const tools = view?.tools;
  if (!tools) {
    return 'Tools unavailable';
  }
  const { granted, missing } = tools;
  if (granted.length === 0 && missing.length === 0) {
    return 'No tools granted';
  }
  const names = granted.slice(0, 6).join(', ');
  const more = granted.length > 6 ? ` +${granted.length - 6} more` : '';
  let text = `${granted.length} ${granted.length === 1 ? 'tool' : 'tools'}`;
  if (names.length > 0) {
    text += ` · ${names}${more}`;
  }
  if (missing.length > 0) {
    const missingNames = missing.slice(0, 4).join(', ');
    const missingMore = missing.length > 4 ? ` +${missing.length - 4} more` : '';
    text += ` · ${missing.length} missing: ${missingNames}${missingMore}`;
  }
  return text;
}

function useToolsSummary(orgId: string, agentId: string | null) {
  const query = useQuery({
    ...orgAgentCapabilitiesQuery(orgId, agentId),
    enabled: Boolean(orgId && agentId),
  });
  if (!agentId) {
    return { text: 'Tools unavailable', pending: false, error: false, retry: () => {} };
  }
  if (query.isPending) {
    return {
      text: 'Loading tools…',
      pending: true,
      error: false,
      retry: () => void query.refetch(),
    };
  }
  if (query.isError) {
    return {
      text: 'Could not load tools',
      pending: false,
      error: true,
      retry: () => void query.refetch(),
    };
  }
  return {
    text: toolsTextFromView(query.data),
    pending: false,
    error: false,
    retry: () => void query.refetch(),
  };
}

export function useEvalAgentToolsSummary(orgId: string, agent: AgentPublic | null) {
  return useToolsSummary(orgId, agent?.id ?? null);
}

function variantExplicitTools(variant: EvalVariantView): string[] | null {
  const raw = variant.snapshot.config.toolsJson;
  if (!Array.isArray(raw)) {
    return null;
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

function variantPackConfig(variant: EvalVariantView): string | null {
  const config = variant.snapshot.config;
  const raw = config.capabilitiesJson ?? config.packs ?? config.capabilities;
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const keys = Object.keys(raw);
    return keys.length > 0 ? `Configured via packs (${keys.join(', ')})` : 'Configured via packs';
  }
  if ('capabilitiesJson' in config || 'packs' in config || 'capabilities' in config) {
    return 'Configured via packs';
  }
  return null;
}

export function variantUsesBaseTools(variant: EvalVariantView, baseAgent: AgentPublic | null) {
  if (!baseAgent) {
    return false;
  }
  if (variantExplicitTools(variant) !== null) {
    return false;
  }
  return variantPackConfig(variant) === null;
}

export function useEvalVariantToolsSummary(
  orgId: string,
  variant: EvalVariantView | null,
  baseAgent: AgentPublic | null,
) {
  const baseTools = useToolsSummary(
    orgId,
    variant && variantUsesBaseTools(variant, baseAgent) ? (baseAgent?.id ?? null) : null,
  );
  if (!variant) {
    return { text: 'Tools unavailable', pending: false, error: false, retry: () => {} };
  }
  const explicit = variantExplicitTools(variant);
  if (explicit !== null) {
    if (explicit.length === 0) {
      return { text: 'Explicit allowlist: 0 tools', pending: false, error: false, retry: () => {} };
    }
    const names = explicit.slice(0, 6).join(', ');
    const more = explicit.length > 6 ? ` +${explicit.length - 6} more` : '';
    return {
      text: `${explicit.length} ${explicit.length === 1 ? 'tool' : 'tools'} · ${names}${more}`,
      pending: false,
      error: false,
      retry: () => {},
    };
  }
  const packs = variantPackConfig(variant);
  if (packs !== null) {
    return { text: packs, pending: false, error: false, retry: () => {} };
  }
  if (baseAgent) {
    return baseTools;
  }
  return { text: 'Configured via packs', pending: false, error: false, retry: () => {} };
}

export function useEvalModeText(orgId: string, modeId: string | null | undefined): string {
  const query = useQuery(orgModePresetsQuery(orgId));
  if (!modeId) {
    return 'Default';
  }
  const preset = query.data?.items.find((item) => item.id === modeId);
  if (!preset) {
    return modeId;
  }
  return preset.name === preset.id ? preset.name : `${preset.name} (${preset.id})`;
}
