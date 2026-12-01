import { type EntityKind, isEntityKind } from './entity-kinds';
export const ENTITY_HREF_PREFIX = 'entity:';
export interface EntityLink {
  kind: EntityKind;
  id: string;
}
export function entityHref(kind: EntityKind, id: string): string {
  return `${ENTITY_HREF_PREFIX}${kind}:${id}`;
}
export function entityMarkdownLink(kind: EntityKind, label: string, id: string): string {
  return `[${escapeLinkLabel(label)}](${entityHref(kind, id)})`;
}
export function parseEntityHref(href: string | undefined): EntityLink | null {
  if (!href?.startsWith(ENTITY_HREF_PREFIX)) {
    return null;
  }
  const rest = href.slice(ENTITY_HREF_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0) {
    return null;
  }
  const kind = rest.slice(0, separator);
  const id = rest.slice(separator + 1);
  if (!isEntityKind(kind) || id.length === 0) {
    return null;
  }
  return { kind, id };
}
function escapeLinkLabel(label: string): string {
  return label.replace(/([\\[\]])/g, '\\$1');
}
