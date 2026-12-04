import type { DiscoveredModel, ModelKind } from '../../../ports/models.ts';
import { asNumber, asRecord, asString, itemsOf, topProviderOf } from './parse.ts';

export function parseDashScopeList(json: unknown): DiscoveredModel[] {
  const found: DiscoveredModel[] = [];
  for (const item of itemsOf(json)) {
    const mapped = mapDashScopeModel(item);
    if (mapped) {
      found.push(mapped);
    }
  }
  return found;
}
function mapDashScopeModel(item: unknown): DiscoveredModel | undefined {
  const record = asRecord(item);
  const name = asString(record?.id);
  if (!record || !name) {
    return undefined;
  }
  const kind = dashScopeKind(name);
  const hasReasoning = kind === 'chat' && /think|reason|qwq|qwen3/i.test(name);
  const contextLength = asNumber(record.context_length) ?? asNumber(record.context_window);
  const maxOutput = asNumber(record.max_output_tokens) ?? asNumber(record.max_completion_tokens);
  return {
    name,
    kind,
    context_length: contextLength,
    top_provider: topProviderOf(contextLength, maxOutput),
    effort: hasReasoning ? ['none', 'low', 'medium', 'xhigh'] : undefined,
    raw: item,
  };
}
function dashScopeKind(name: string): ModelKind {
  if (/embed/i.test(name)) {
    return 'embed';
  }
  if (/rerank/i.test(name)) {
    return 'rerank';
  }
  if (/decision/i.test(name)) {
    return 'decision';
  }
  if (/video|-(t2v|i2v|r2v)(\d|$)/i.test(name)) {
    return 'video';
  }
  if (/tts|asr|audio|qwen3-live/i.test(name) && !/vl|omni/i.test(name)) {
    return 'audio';
  }
  if (/(^|-)(image|wanx)/i.test(name)) {
    return 'image';
  }
  return 'chat';
}
