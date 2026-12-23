export interface ListThreadsQueryOptions {
  includeArchived?: boolean;
  includeWorkflows?: boolean;
  categories?: readonly string[];
  issueBoardId?: string | null;
  excludeIssueStatusKeys?: readonly string[];
  onlyActive?: boolean;
  excludeFinished?: boolean;
}

export function listThreadsQuery(options: ListThreadsQueryOptions): string {
  const params = new URLSearchParams();
  if (options.includeArchived) {
    params.set('includeArchived', 'true');
  }
  if (options.includeWorkflows) {
    params.set('includeWorkflows', 'true');
  }
  if (options.categories !== undefined) {
    params.set('categories', [...new Set(options.categories)].sort().join(','));
  }
  if (options.issueBoardId) {
    params.set('issueBoardId', options.issueBoardId);
  }
  if (options.excludeIssueStatusKeys !== undefined) {
    params.set(
      'excludeIssueStatusKeys',
      [...new Set(options.excludeIssueStatusKeys)].sort().join(','),
    );
  }
  if (options.onlyActive) {
    params.set('onlyActive', 'true');
  }
  if (options.excludeFinished) {
    params.set('excludeFinished', 'true');
  }
  const query = params.toString();
  return query.length > 0 ? `?${query}` : '';
}
