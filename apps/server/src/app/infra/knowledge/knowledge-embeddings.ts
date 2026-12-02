import {
  type EmbeddingModelRef,
  type EmbeddingsPort,
  StudioEmbeddings,
  type StudioEmbeddingsDeps,
} from '../../domain/knowledge/embeddings.ts';
import type { KnowledgeSettingsRecord } from './knowledge-index-types.ts';

const UNAVAILABLE_EMBEDDINGS: EmbeddingsPort = {
  available: () => Promise.resolve(false),
  configuredModelRef: () => undefined,
  embed: () =>
    Promise.reject(new Error('knowledge vector backend needs embedProvider and embedModel')),
};

export function modelRefFromSettings(
  settings: KnowledgeSettingsRecord,
): EmbeddingModelRef | undefined {
  if (!settings.embedProvider || !settings.embedModel) {
    return undefined;
  }
  return { provider: settings.embedProvider, model: settings.embedModel };
}

export function embedRefOf(embeddings: EmbeddingsPort | undefined): string | null {
  const resolved = embeddings?.configuredModelRef();
  return resolved ? `${resolved.provider}/${resolved.model}` : null;
}

export function embeddingsForSettings(
  deps: StudioEmbeddingsDeps,
  settings: KnowledgeSettingsRecord,
  _sourceId: string,
): EmbeddingsPort {
  const modelRef = modelRefFromSettings(settings);
  if (!modelRef) {
    return UNAVAILABLE_EMBEDDINGS;
  }
  return new StudioEmbeddings({
    ...deps,
    modelRef,
  });
}
