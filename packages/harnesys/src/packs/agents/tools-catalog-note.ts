const EMPTY_NOTE =
  "no tools match these filters; call tools_catalog() without filters, or use load_tools for this run's view";

export function catalogPageNote(page: {
  count: number;
  total: number;
  nextOffset?: number;
}): string | undefined {
  if (page.total === 0) {
    return EMPTY_NOTE;
  }
  if (page.nextOffset !== undefined) {
    return `showing ${page.count} of ${page.total}; continue with offset=${page.nextOffset} or narrow with query/exposure/state/source/group`;
  }
  return page.total > page.count
    ? `showing ${page.count} of ${page.total}; this is the last page`
    : undefined;
}
