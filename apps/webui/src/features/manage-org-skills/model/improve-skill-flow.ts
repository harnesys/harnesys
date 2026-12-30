import { sendMessage } from '@/features/send-message';

export function improveSkillPrompt(skillName: string): string {
  return [
    `Review this conversation and its runs, then propose an update to the organization skill "${skillName}".`,
    `1. Call skills with action "get" and name "${skillName}" to read the current skill text and files.`,
    '2. Decide what should change in description, whenToUse, instructions and/or files based on what worked or failed here.',
    `3. Call skills with action "propose_update", name "${skillName}", a short rationale, and only the changed fields (files must be the full supporting file list).`,
    '4. Do not call action "update" and do not apply the change yourself — the owner reviews the diff in Inbox.',
    'If nothing should change, say so and do not create a proposal.',
  ].join('\n');
}

export async function proposeSkillImprovement(threadId: string, skillName: string): Promise<void> {
  await sendMessage({ threadId, content: improveSkillPrompt(skillName) });
}
