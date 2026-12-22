import type {
  CatalogItem,
  ImportPresetsResponse,
  ListPresetDetailsResponse,
  ListPresetsQuery,
  ListPresetsResponse,
  PresetDetail,
  PresetKind,
  SavePresetBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson, apiUrl } from './client';
import { authenticatedFetch } from './session';

export const presetsQueryKey = ['presets'] as const;

export function presetsQueryKeyFor(query?: ListPresetsQuery) {
  return [...presetsQueryKey, query?.kind ?? 'all', query?.origin ?? 'all'] as const;
}

function presetsUrl(query?: ListPresetsQuery): string {
  const params = new URLSearchParams();
  if (query?.kind) {
    params.set('kind', query.kind);
  }
  if (query?.origin) {
    params.set('origin', query.origin);
  }
  if (query?.expand) {
    params.set('expand', query.expand);
  }
  const suffix = params.toString();
  return suffix ? `/api/presets?${suffix}` : '/api/presets';
}

export async function listPresets(query?: ListPresetsQuery): Promise<CatalogItem[]> {
  const response = await apiJson<ListPresetsResponse>(presetsUrl(query));
  return response.items;
}

export function listPresetDetails(query?: ListPresetsQuery): Promise<PresetDetail[]> {
  return apiJson<ListPresetDetailsResponse>(presetsUrl({ ...query, expand: 'body' })).then(
    (response) => response.items,
  );
}

export function presetsQuery(query?: ListPresetsQuery) {
  return queryOptions({
    queryKey: presetsQueryKeyFor(query),
    queryFn: () => listPresets(query),
  });
}

export function presetDetailsQuery(query?: ListPresetsQuery) {
  return queryOptions({
    queryKey: [...presetsQueryKey, 'details', query?.kind ?? 'all', query?.origin ?? 'all'],
    queryFn: () => listPresetDetails(query),
  });
}

export function savePreset(body: SavePresetBody): Promise<PresetDetail> {
  return apiJson<PresetDetail>('/api/presets', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deletePreset(kind: PresetKind, id: string): Promise<void> {
  return apiJson<void>(`/api/presets/${kind}/${id}`, { method: 'DELETE' });
}

export function importPresets(file: File): Promise<ImportPresetsResponse> {
  const form = new FormData();
  form.set('file', file, file.name);
  return apiJson<ImportPresetsResponse>('/api/presets/import', {
    method: 'POST',
    body: form,
  });
}

export async function exportPresetDownload(kind: PresetKind, id: string): Promise<string> {
  const response = await authenticatedFetch(apiUrl(`/api/presets/${kind}/${id}/export`));
  if (!response.ok) {
    let message = `Export failed: ${response.status}`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === 'string' && body.error.length > 0) {
        message = body.error;
      }
    } catch {
      // keep status message
    }
    throw new Error(message);
  }
  const slug = id.split('/')[1] ?? 'preset';
  const fallbackName = kind === 'agent' ? `${slug}.agent-preset.zip` : `${slug}.board-preset.json`;
  const fileName =
    fileNameFromDisposition(response.headers.get('content-disposition')) ?? fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
  return fileName;
}

function fileNameFromDisposition(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const match = /filename="([^"]+)"/.exec(value);
  return match?.[1] ?? null;
}
