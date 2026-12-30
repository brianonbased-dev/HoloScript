/**
 * Neuromorphic NIR Trait Constants (15 traits)
 *
 * The exact 15 trait names mapped by `NIR_TRAIT_MAP` in
 * `packages/core/src/compiler/NIRTraitMap.ts`. Included in
 * `buildKnownTraitSet()` so `KnownTraits.ts` recognizes them and does not
 * emit HS1006 unknown-trait warnings.
 *
 * Note: `scaling` is also a container trait in `universal-service.ts:229`;
 * its existing container meaning is unchanged.
 */

export const NEUROMORPHIC_NIR_TRAITS = [
  'lif_neuron',
  'cuba_lif_neuron',
  'if_neuron',
  'leaky_integrator',
  'integrator',
  'synaptic_connection',
  'linear_connection',
  'conv_connection',
  'spike_encoder',
  'rate_encoder',
  'spike_decoder',
  'spike_delay',
  'spike_pooling',
  'flatten',
  'scaling',
] as const;

export type NeuromorphicNIRTraitName = (typeof NEUROMORPHIC_NIR_TRAITS)[number];
