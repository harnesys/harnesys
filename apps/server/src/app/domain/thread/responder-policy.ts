export interface ResponderMember {
  id: string;
  name: string;
}

export interface ResponderInput {
  text: string;
  /** Agent ids explicitly addressed by the composer's mentionedActorIds or a target picker. */
  explicitAgentIds?: readonly string[];
  /** Old clients and transports have no actor ids; parse their text for member handles. */
  parseTextMentions?: boolean;
  repliedToAgentId?: string | null;
  members: ResponderMember[];
  autoReplyAgentId?: string | null;
  /** False (`Ignore @mentions`) ignores every address and routes to every member. */
  allowMentions?: boolean;
  /** When false (responder mode 'mention'), the pinned agent never answers unaddressed messages. */
  autoFallback?: boolean;
  /** Last resort for a chat: its only agent member when nobody addressed it. */
  singleAgentId?: string | null;
}

const MENTION_PATTERN = /(?<![\p{L}\p{N}._-])@([\p{L}\p{N}._-]{1,64})/gu;
const FENCE_PATTERN = /^\s*(```|~~~)/;
const CODE_SPAN_PATTERN = /(`+[^`]*`+)/;

export function mentionSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}._-]/gu, '');
}

function memberAliases(members: ResponderMember[]): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const member of members) {
    aliases.set(member.name.toLowerCase(), member.id);
    const slug = mentionSlug(member.name);
    if (slug) {
      aliases.set(slug, member.id);
    }
  }
  return aliases;
}

export function mentionedNames(text: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let fenced = false;
  for (const line of text.split('\n')) {
    if (FENCE_PATTERN.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) {
      collectMentions(line, names, seen);
    }
  }
  return names;
}

function collectMentions(line: string, names: string[], seen: Set<string>): void {
  const parts = line.split(CODE_SPAN_PATTERN);
  for (let index = 0; index < parts.length; index += 2) {
    for (const match of (parts[index] ?? '').matchAll(MENTION_PATTERN)) {
      const name = match[1]?.toLowerCase();
      if (!name || seen.has(name)) {
        continue;
      }
      seen.add(name);
      names.push(name);
    }
  }
}

export function resolveMentionedAgentIds(text: string, members: ResponderMember[]): string[] {
  const aliases = memberAliases(members);
  const ids: string[] = [];
  for (const name of mentionedNames(text)) {
    const id = aliases.get(name);
    if (id !== undefined && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

export function memberIdByName(name: string, members: ResponderMember[]): string | undefined {
  const normalized = name.trim().toLowerCase();
  return memberAliases(members).get(normalized);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one mention-gating policy path resolves explicit, text, reply and fallback responders
export function resolveResponders(input: ResponderInput): string[] {
  if (input.allowMentions === false) {
    const everyone: string[] = [];
    for (const member of input.members) {
      if (!everyone.includes(member.id)) {
        everyone.push(member.id);
      }
    }
    return everyone;
  }
  const members = new Set(input.members.map((member) => member.id));
  const addressed: string[] = [];
  const push = (agentId: string | null | undefined): void => {
    if (!agentId || !members.has(agentId) || addressed.includes(agentId)) {
      return;
    }
    addressed.push(agentId);
  };
  for (const agentId of input.explicitAgentIds ?? []) {
    push(agentId);
  }
  if (input.parseTextMentions !== false) {
    const aliases = memberAliases(input.members);
    for (const name of mentionedNames(input.text)) {
      push(aliases.get(name) ?? null);
    }
  }
  push(input.repliedToAgentId ?? null);
  if (addressed.length > 0) {
    return addressed;
  }
  if (input.autoFallback === false) {
    return [];
  }
  push(input.autoReplyAgentId ?? null);
  if (addressed.length === 0) {
    push(input.singleAgentId ?? null);
  }
  return addressed;
}
