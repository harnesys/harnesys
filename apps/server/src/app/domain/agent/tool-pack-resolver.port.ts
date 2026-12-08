import type { PackAssignment } from 'harnesys';

export abstract class ToolPackResolverPort {
  abstract resolve(
    tools: readonly string[],
    declarations: Record<string, PackAssignment>,
  ): Promise<Record<string, PackAssignment>>;

  /** Tools whose owning pack is not declared for the agent (host/core tools are not blocked). */
  abstract blockedTools(
    tools: readonly string[],
    declarations: Record<string, PackAssignment>,
  ): Promise<string[]>;
}
