export function queuedMessageClientEventId(item: {
  itemId: string;
  clientEventId: string | null;
}): string {
  return item.clientEventId ?? `queue:${item.itemId}`;
}
