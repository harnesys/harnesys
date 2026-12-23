export const THREAD_ATTACHMENT_HREF_PREFIX = 'thread-attachment:';

export interface ThreadAttachmentLink {
  threadId: string;
  attachmentId: string;
}

export function threadAttachmentHref(threadId: string, attachmentId: string): string {
  return `${THREAD_ATTACHMENT_HREF_PREFIX}${threadId}:${attachmentId}`;
}

export function threadAttachmentMarkdownLink(
  label: string,
  threadId: string,
  attachmentId: string,
): string {
  return `[${escapeLinkLabel(label)}](${threadAttachmentHref(threadId, attachmentId)})`;
}

export function parseThreadAttachmentHref(href: string | undefined): ThreadAttachmentLink | null {
  if (!href?.startsWith(THREAD_ATTACHMENT_HREF_PREFIX)) {
    return null;
  }
  const rest = href.slice(THREAD_ATTACHMENT_HREF_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0 || separator === rest.length - 1) {
    return null;
  }
  const threadId = rest.slice(0, separator);
  const attachmentId = rest.slice(separator + 1);
  if (attachmentId.includes(':')) {
    return null;
  }
  return { threadId, attachmentId };
}

const PLACEHOLDER_START = '\uE000att:';
const PLACEHOLDER_MIDDLE = '\uE001';
const PLACEHOLDER_END = '\uE000';
const PLACEHOLDER_PATTERN = /\uE000att:([^\uE001]+)\uE001([^\uE000]*)\uE000/g;

export function attachmentPlaceholder(token: string, label: string): string {
  return `${PLACEHOLDER_START}${token}${PLACEHOLDER_MIDDLE}${label}${PLACEHOLDER_END}`;
}

export function resolveAttachmentPlaceholders(
  text: string,
  resolve: (token: string, label: string) => string | null,
): string {
  return text.replace(PLACEHOLDER_PATTERN, (_match, token: string, label: string) => {
    return resolve(token, label) ?? label;
  });
}

const THREAD_ATTACHMENT_LINK_PATTERN =
  /([ \t]*)\[(?:\\.|[^\]\\])*\]\(thread-attachment:[^\s)]+\)([ \t]*)/g;

export function stripThreadAttachmentLinks(text: string): string {
  if (!text.includes(THREAD_ATTACHMENT_HREF_PREFIX)) {
    return text;
  }
  return text.replace(
    THREAD_ATTACHMENT_LINK_PATTERN,
    (match, _lead: string, _trail: string, offset: number, whole: string) => {
      const before = offset > 0 ? whole[offset - 1] : '';
      const after = whole[offset + match.length] ?? '';
      const joinsText =
        before !== '' &&
        after !== '' &&
        !/\s/.test(before) &&
        !/\s/.test(after) &&
        !/^[,.;:!?)\]]/.test(after);
      return joinsText ? ' ' : '';
    },
  );
}

function escapeLinkLabel(label: string): string {
  return label.replace(/([\\[\]])/g, '\\$1');
}
