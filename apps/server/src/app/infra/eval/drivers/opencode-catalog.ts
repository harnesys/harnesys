export interface OpencodeCatalogMetadata {
  readonly providerLabels: ReadonlyMap<string, string>;
  readonly modelLabels: ReadonlyMap<string, string>;
  readonly modelEfforts: ReadonlyMap<string, readonly string[]>;
}

export function emptyOpencodeCatalogMetadata(): OpencodeCatalogMetadata {
  return { providerLabels: new Map(), modelLabels: new Map(), modelEfforts: new Map() };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function trimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function skipJsonString(input: string, start: number): number {
  let index = start + 1;
  while (index < input.length) {
    if (input[index] === '\\') {
      index += 2;
      continue;
    }
    if (input[index] === '"') {
      return index + 1;
    }
    index += 1;
  }
  return index;
}

function skipLineComment(input: string, start: number): number {
  let index = start;
  while (index < input.length && input[index] !== '\n' && input[index] !== '\r') {
    index += 1;
  }
  return index;
}

function skipBlockComment(input: string, start: number): number {
  let index = start;
  while (index + 1 < input.length && !(input[index] === '*' && input[index + 1] === '/')) {
    index += 1;
  }
  return Math.min(input.length, index + 2);
}

function stripJsonComments(input: string): string {
  let out = '';
  let index = 0;
  while (index < input.length) {
    const char = input[index] ?? '';
    const next = input[index + 1] ?? '';
    if (char === '"') {
      const end = skipJsonString(input, index);
      out += input.slice(index, end);
      index = end;
      continue;
    }
    if (char === '/' && next === '/') {
      index = skipLineComment(input, index + 2);
      continue;
    }
    if (char === '/' && next === '*') {
      index = skipBlockComment(input, index + 2);
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

function nextNonWhitespaceIndex(input: string, start: number): number {
  let index = start;
  while (index < input.length && /\s/.test(input[index] ?? '')) {
    index += 1;
  }
  return index;
}

function stripTrailingCommas(input: string): string {
  let out = '';
  let index = 0;
  while (index < input.length) {
    const char = input[index] ?? '';
    if (char === '"') {
      const end = skipJsonString(input, index);
      out += input.slice(index, end);
      index = end;
      continue;
    }
    if (char === ',') {
      const next = input[nextNonWhitespaceIndex(input, index + 1)];
      if (next === '}' || next === ']') {
        index += 1;
        continue;
      }
    }
    out += char;
    index += 1;
  }
  return out;
}

export function parseJsonc(input: string): unknown {
  return JSON.parse(stripTrailingCommas(stripJsonComments(input)));
}

interface MetadataMaps {
  providerLabels: Map<string, string>;
  modelLabels: Map<string, string>;
  modelEfforts: Map<string, string[]>;
}

function effortValuesOf(rawModel: unknown): string[] {
  const reasoningOptions = asRecord(rawModel)?.reasoning_options;
  if (!Array.isArray(reasoningOptions)) {
    return [];
  }
  const efforts: string[] = [];
  for (const option of reasoningOptions) {
    const record = asRecord(option);
    if (record?.type !== 'effort' || !Array.isArray(record.values)) {
      continue;
    }
    for (const rawValue of record.values) {
      if (typeof rawValue === 'string' && rawValue.length > 0 && !efforts.includes(rawValue)) {
        efforts.push(rawValue);
      }
    }
  }
  return efforts;
}

function recordModelMetadata(maps: MetadataMaps, key: string, rawModel: unknown): void {
  const name = trimmedString(asRecord(rawModel)?.name);
  if (name !== null) {
    maps.modelLabels.set(key, name);
  }
  const efforts = effortValuesOf(rawModel);
  if (efforts.length > 0) {
    maps.modelEfforts.set(key, efforts);
  }
}

function collectModelArray(
  providerId: string,
  rawModels: readonly unknown[],
  maps: MetadataMaps,
): void {
  for (const item of rawModels) {
    const model = asRecord(item);
    const modelId = trimmedString(model?.id);
    if (modelId !== null) {
      recordModelMetadata(maps, `${providerId}/${modelId}`, model);
    }
  }
}

function collectModelMap(
  providerId: string,
  models: Record<string, unknown>,
  maps: MetadataMaps,
): void {
  for (const [modelId, rawModel] of Object.entries(models)) {
    if (modelId.trim().length > 0) {
      recordModelMetadata(maps, `${providerId}/${modelId}`, rawModel);
    }
  }
}

function collectModels(providerId: string, rawModels: unknown, maps: MetadataMaps): void {
  if (Array.isArray(rawModels)) {
    collectModelArray(providerId, rawModels, maps);
    return;
  }
  const models = asRecord(rawModels);
  if (models !== null) {
    collectModelMap(providerId, models, maps);
  }
}

function collectProviders(raw: Record<string, unknown>, maps: MetadataMaps): void {
  for (const [providerId, rawProvider] of Object.entries(raw)) {
    const provider = asRecord(rawProvider);
    if (provider === null || providerId.trim().length === 0) {
      continue;
    }
    const label = trimmedString(provider.name);
    if (label !== null) {
      maps.providerLabels.set(providerId, label);
    }
    collectModels(providerId, provider.models, maps);
  }
}

function emptyMaps(): MetadataMaps {
  return { providerLabels: new Map(), modelLabels: new Map(), modelEfforts: new Map() };
}

export function parseOpencodeConfigMetadata(contents: readonly string[]): OpencodeCatalogMetadata {
  const maps = emptyMaps();
  for (const content of contents) {
    try {
      const parsed = asRecord(parseJsonc(content));
      const providers = asRecord(parsed?.provider);
      if (providers !== null) {
        collectProviders(providers, maps);
      }
    } catch {
      // Ignore malformed/unsupported config fragments; OpenCode remains source of truth.
    }
  }
  return maps;
}

export function parseOpencodeModelsCacheMetadata(content: string | null): OpencodeCatalogMetadata {
  const maps = emptyMaps();
  if (content === null) {
    return maps;
  }
  try {
    const parsed = asRecord(JSON.parse(content));
    if (parsed !== null) {
      collectProviders(parsed, maps);
    }
  } catch {}
  return maps;
}

export function mergeOpencodeCatalogMetadata(
  base: OpencodeCatalogMetadata,
  override: OpencodeCatalogMetadata,
): OpencodeCatalogMetadata {
  const providerLabels = new Map(base.providerLabels);
  for (const [key, value] of override.providerLabels) {
    providerLabels.set(key, value);
  }
  const modelLabels = new Map(base.modelLabels);
  for (const [key, value] of override.modelLabels) {
    modelLabels.set(key, value);
  }
  const modelEfforts = new Map(base.modelEfforts);
  for (const [key, value] of override.modelEfforts) {
    modelEfforts.set(key, value);
  }
  return { providerLabels, modelLabels, modelEfforts };
}

export function humanizeOpencodeModelLabel(id: string): string {
  const slashIndex = id.indexOf('/');
  const model = slashIndex >= 0 ? id.slice(slashIndex + 1) : id;
  const leaf = model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model;
  const words = leaf.split(/[-_:]+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    return id;
  }
  return words
    .map((word) => (/^[a-z]/.test(word) ? `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}` : word))
    .join(' ');
}
