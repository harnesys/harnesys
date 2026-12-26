import type { SkillRegistry } from 'harnesys';

export class LiveSkillRegistry implements SkillRegistry {
  constructor(
    private readonly current: () => Promise<SkillRegistry>,
    private readonly refresh: () => Promise<unknown>,
  ) {}

  async list() {
    const registry = await this.current();
    return await registry.list();
  }

  async load(id: string) {
    const registry = await this.current();
    return await registry.load(id);
  }

  async loadFile(id: string, relPath: string) {
    const registry = await this.current();
    return await registry.loadFile(id, relPath);
  }

  async reload(): Promise<void> {
    await this.refresh();
  }
}
