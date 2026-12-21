export interface ListThreadsQueryOptions {
  includeArchived?: boolean;
  includeWorkflows?: boolean;
}

export function listThreadsQuery(options: ListThreadsQueryOptions): string {
  const params = new URLSearchParams();
  if (options.includeArchived) {
    params.set('includeArchived', 'true');
  }
  if (options.includeWorkflows) {
    params.set('includeWorkflows', 'true');
  }
  const query = params.toString();
  return query.length > 0 ? `?${query}` : '';
}
