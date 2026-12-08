import type { PackAssignment } from 'harnesys';

export abstract class ToolPackResolverPort {
  abstract resolve(
    tools: readonly string[],
    declarations: Record<string, PackAssignment>,
  ): Promise<Record<string, PackAssignment>>;
}
