import { sendMessage } from '@/features/send-message';

export function createSkillPrompt(): string {
  return [
    'Turn the most recent successfully completed task in this conversation into a reusable organization skill for yourself and other agents.',
    '1. Identify the target work: review this conversation and its runs and pick the last task that was actually completed successfully, using the recent turns that led to it. If the latest task is unfinished or failed, use the most recent completed task instead. Do not invent details that are not in the conversation.',
    '2. Reflect before writing: reconstruct what the task required, which steps, tools and decisions actually worked, what verified success, and which actions were redundant, wrong or caused stumbles. Work out the most efficient and reliable sequence using only tools and capabilities that are actually available in this environment; do not invent unavailable tools or rely on permission bypasses or one-off workarounds.',
    '3. Check for an existing skill: call skills with action "list" using key terms from this kind of task, and call action "get" on plausible matches. If an existing skill already covers this kind of task, do not create a duplicate — call skills with action "propose_update", name, a short rationale and the improved fields instead.',
    '4. Otherwise create an organization skill: call skills with action "create" (default organization scope) and provide:',
    '   - name: a short kebab-case name for this kind of task, not the specific ticket or project;',
    '   - description: one sentence saying what the skill does;',
    '   - whenToUse: concrete triggers — task types, situations and keywords that should make an agent load this skill before starting similar work;',
    '   - instructions: concise, reusable step-by-step guidance with preconditions, the ordered actions (including exact tool calls or commands where they matter), decision points, pitfalls to avoid (including mistakes seen in this conversation) and how to verify the result.',
    '5. Keep the skill general: remove thread-specific names, paths, secrets and one-off data; include only knowledge that helps next time. If there is no clearly repeatable process, say so and do not create anything.',
    '6. Reply with the created skill name (or the existing skill and proposal id) and a short summary of what you captured.',
  ].join('\n');
}

export async function requestSkillCreation(threadId: string): Promise<void> {
  await sendMessage({ threadId, content: createSkillPrompt() });
}
