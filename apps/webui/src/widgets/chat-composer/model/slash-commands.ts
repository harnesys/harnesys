import { compactThread } from '@/features/compact-thread';
import { useIdeStore } from '@/features/ide';
import { requestSkillCreation } from '@/features/manage-org-skills/model/create-skill-flow';
import { openWorkflowFromChat } from '@/features/workflows/library';
import { getActiveOrgId } from '@/shared/api/active-org';
import { studioPath } from '@/shared/config/routes';
import type { EntityKind } from '@/shared/lib/entity-kinds';
import { toast } from '@/shared/ui/toast';
export interface SlashCommandContext {
  threadId: string;
}
export type SlashCommandOutcome =
  | {
      type: 'execute';
      run(ctx: SlashCommandContext): Promise<string | undefined>;
    }
  | {
      type: 'picker';
      kind: EntityKind;
    }
  | {
      type: 'prompt';
    }
  | {
      type: 'skill-improve';
    };
export interface SlashCommand {
  name: string;
  description: string;
  outcome: SlashCommandOutcome;
}
export const SLASH_COMMANDS: SlashCommand[] = [
  {
    name: 'compact',
    description: 'Compact this thread window now',
    outcome: {
      type: 'execute',
      async run(ctx) {
        const result = await compactThread({ threadId: ctx.threadId });
        if (result.compacted) {
          return undefined;
        }
        if (result.reason === 'invalid-output-reserve') {
          return 'Compaction unavailable: output reserve exceeds the context window';
        }
        if (result.reason === 'resume-pending') {
          return 'Compaction unavailable: a run is still in progress';
        }
        if (result.reason === 'run-paused') {
          return 'Compaction unavailable: the run is paused waiting for input';
        }
        if (result.reason === 'already-covered') {
          return 'History is already fully compacted';
        }
        if (result.reason === 'hook-blocked') {
          return 'Compaction blocked by a PreCompact hook';
        }
        if (result.reason === 'breaker-open') {
          return 'Compaction paused: the last summary attempts failed repeatedly';
        }
        if (result.reason === 'rapid-refill') {
          return 'Compaction paused: context refills immediately after each compaction';
        }
        if (result.reason === 'empty-history') {
          return 'Nothing to compact: the thread has no messages';
        }
        if (result.reason === 'compaction-in-progress') {
          return 'Compaction is already running';
        }
        if (result.reason === 'cancelled') {
          return 'Compaction cancelled';
        }
        if (result.reason === 'no-cut-plan') {
          return 'Nothing to compact: the tail is protected by recent-turn settings';
        }
        return 'Nothing to compact';
      },
    },
  },
  {
    name: 'prompt',
    description: 'Insert a prompt at the cursor',
    outcome: { type: 'prompt' },
  },
  {
    name: 'skills',
    description: 'Attach a skill to this message',
    outcome: { type: 'picker', kind: 'skill' },
  },
  {
    name: 'improve-skill',
    description: 'Improve a skill from this conversation',
    outcome: { type: 'skill-improve' },
  },
  {
    name: 'create-skill',
    description: 'Create a skill from the latest completed work',
    outcome: {
      type: 'execute',
      async run(ctx) {
        await requestSkillCreation(ctx.threadId);
        return undefined;
      },
    },
  },
  {
    name: 'workflow',
    description: 'Run a workflow with arguments',
    outcome: {
      type: 'execute',
      async run() {
        const orgId = getActiveOrgId();
        if (!orgId) {
          return 'No active organization';
        }
        const run = await openWorkflowFromChat(orgId);
        if (!run) {
          return undefined;
        }
        const href = studioPath.workflowRun(orgId, run.definitionId, run.id);
        const open = () => {
          useIdeStore.getState().openWorkflow(orgId, run.definitionId, { runId: run.id });
          window.location.assign(href);
        };
        toast.add({
          title: 'Workflow run started',
          description: `${run.definitionName ?? 'Workflow'} · run ${run.id.slice(0, 8)}…`,
          actionProps: { children: 'Open run', onClick: open },
          data: { onClick: open },
        });
        return undefined;
      },
    },
  },
];
