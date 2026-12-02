import { Module } from '@harnesys/brix';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { ModePresetRegistryAdapter } from './mode-preset-registry.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: ModePresetRegistryPort, useClass: ModePresetRegistryAdapter }],
  exports: [ModePresetRegistryPort],
})
export class ModePresetsModule {}
