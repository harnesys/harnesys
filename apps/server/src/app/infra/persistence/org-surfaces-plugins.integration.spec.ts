import { describe, expect, test } from 'bun:test';
import { PluginNotFoundException } from '../../domain/plugin/plugin.error.ts';
import { eachSurfaceDialect, pluginRecord, seedOrg } from './org-surfaces.fixture.ts';

eachSurfaceDialect((harness) => {
  describe('plugins', () => {
    test('registry, approval race, and cascading delete', async () => {
      const orgA = await seedOrg(harness, 'plugins-a');
      const orgB = await seedOrg(harness, 'plugins-b');
      await harness.plugins.upsert(pluginRecord('demo', orgA, '1.0.0'));
      await harness.plugins.upsert(pluginRecord('demo', orgB, '2.0.0'));
      expect((await harness.plugins.list(orgA))[0]?.revision).toBe('1.0.0');
      expect((await harness.plugins.findByName(orgB, 'demo'))?.revision).toBe('2.0.0');
      await expect(harness.plugins.setGrants(orgA, 'missing', ['content'])).rejects.toBeInstanceOf(
        PluginNotFoundException,
      );

      const granted = await harness.plugins.setGrants(orgA, 'demo', ['content', 'network']);
      expect(granted.grants).toEqual({ content: true, network: true });
      const option = await harness.plugins.setOption(orgA, 'demo', 'theme', 'dark');
      expect(option.options.theme).toBe('dark');

      await Promise.all([
        harness.plugins.approveServer(orgA, 'demo', 'server-1'),
        harness.plugins.approveServer(orgA, 'demo', 'server-1'),
        harness.plugins.approveServer(orgA, 'demo', 'server-2'),
      ]);
      expect((await harness.plugins.approvals(orgA, 'demo')).sort()).toEqual([
        'server-1',
        'server-2',
      ]);
      expect(await harness.plugins.approvals(orgB, 'demo')).toEqual([]);

      await harness.plugins.setServerDisabled('demo', 'server-1', orgA, true);
      expect(await harness.plugins.isServerDisabled('demo', 'server-1', orgA)).toBe(true);
      expect(await harness.plugins.isServerDisabled('demo', 'server-1', orgB)).toBe(false);
      expect(await harness.plugins.listDisabledServers(orgA)).toEqual([
        { pluginName: 'demo', serverId: 'server-1' },
      ]);

      await harness.plugins.delete(orgA, 'demo');
      expect(await harness.plugins.findByName(orgA, 'demo')).toBeUndefined();
      expect(await harness.plugins.approvals(orgA, 'demo')).toEqual([]);
      expect(await harness.plugins.isServerDisabled('demo', 'server-1', orgA)).toBe(false);
      expect((await harness.plugins.list(orgB)).map((row) => row.name)).toEqual(['demo']);
    });
  });
});
