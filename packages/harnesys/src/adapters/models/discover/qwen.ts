import { QWEN_DEFAULT_URL } from '../../../constants.ts';
import type { DiscoveredModel, DiscoverInput } from '../../../ports/models.ts';
import { parseDashScopeList } from './dashscope.ts';
import { fetchListedModels } from './fetch-list.ts';
import { bearerHeaders, modelsUrl } from './request.ts';

export { QWEN_DEFAULT_URL };
export function listQwenModels(input: DiscoverInput): Promise<DiscoveredModel[]> {
  return fetchListedModels({
    url: modelsUrl(input, QWEN_DEFAULT_URL),
    headers: bearerHeaders(input),
    fetch: input.fetch,
    parse: parseDashScopeList,
  });
}
