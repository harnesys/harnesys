import { Fragment } from 'react';
import { cyclopsLayers, visorLayers } from './agent-live-emoji-pack-mascots-a';
import { catLayers, orbitLayers } from './agent-live-emoji-pack-mascots-b';
import { capsuleLayers, sleepyLayers } from './agent-live-emoji-pack-mascots-c';
import { bunnyLayers, targetLayers } from './agent-live-emoji-pack-mascots-d';
import { PackDefs, type PackLayer, type PackProps } from './agent-live-emoji-pack-parts';

export const PACK_MASCOT_VARIANTS = [
  'cyclops',
  'visor',
  'cat',
  'orbit',
  'capsule',
  'sleepy',
  'target',
  'bunny',
] as const;

export type PackMascotVariant = (typeof PACK_MASCOT_VARIANTS)[number];

type LayerRenderer = (props: PackProps) => PackLayer[];

const PACK_LAYERS: Record<PackMascotVariant, LayerRenderer> = {
  cyclops: cyclopsLayers,
  visor: visorLayers,
  cat: catLayers,
  orbit: orbitLayers,
  capsule: capsuleLayers,
  sleepy: sleepyLayers,
  target: targetLayers,
  bunny: bunnyLayers,
};

export function PackMascot({ variant, prefix }: { variant: PackMascotVariant; prefix: string }) {
  const layers = PACK_LAYERS[variant]({ prefix });
  return (
    <svg viewBox="0 0 240 240" aria-hidden="true" className="agent-live-emoji__pack">
      <PackDefs prefix={prefix} />
      {layers
        .filter((layer) => !layer.animatedOnly)
        .map((layer) => (
          <Fragment key={layer.id}>{layer.content}</Fragment>
        ))}
    </svg>
  );
}

export function PackMascotStage({
  variant,
  prefix,
}: {
  variant: PackMascotVariant;
  prefix: string;
}) {
  const layers = PACK_LAYERS[variant]({ prefix });
  return (
    <>
      <svg aria-hidden="true" className="agent-live-emoji__defs">
        <PackDefs prefix={prefix} />
      </svg>
      {layers.map((layer) => (
        <span
          key={layer.id}
          className={`agent-live-emoji__plane agent-live-emoji__plane--${layer.id}`}
        >
          <svg viewBox="0 0 240 240" aria-hidden="true" className="agent-live-emoji__art">
            {layer.content}
          </svg>
        </span>
      ))}
    </>
  );
}
