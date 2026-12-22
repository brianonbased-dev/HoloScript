/**
 * Seam contract tests for HoloEmbed's side of the Graph -> Embed text handoff
 * and the identity of saved vectors. Each test was shown RED against a planted
 * fault before it was accepted (see the PR description).
 */
import { describe, it, expect } from 'vitest';
import {
  HoloEmbedEncoder,
  HOLOEMBED_TEXT_MARKERS,
  describeHoloEmbedEncoderConfig,
} from '../HoloEmbedEncoder.js';

const cosine = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + v * b[i]!, 0);

const INDEXED_TEXT = [
  'typescript class CommunityDetector in src/CommunityDetector.ts',
  HOLOEMBED_TEXT_MARKERS.semanticAliases,
  'group related files clusters cluster modules boundaries',
  HOLOEMBED_TEXT_MARKERS.graphContext,
  'file purpose Detects module boundaries with Louvain communities.',
].join(' ');

describe('HoloEmbed text contract', () => {
  it('alias weighting actually changes the vector (weighted vs unweighted, same text)', () => {
    const on = new HoloEmbedEncoder({ weightSemanticAliases: true });
    const off = new HoloEmbedEncoder({ weightSemanticAliases: false });
    const query = on.encodeText('group related files clusters');
    const weighted = cosine(query, on.encodeText(INDEXED_TEXT));
    const unweighted = cosine(query, off.encodeText(INDEXED_TEXT));
    expect(weighted).toBeGreaterThan(unweighted + 1e-4);
  });

  it('pins the default encoder fingerprint; change it only with a deliberate version note', () => {
    // If this fails, HoloEmbed's vector meaning changed (algorithm, weight, package
    // list or text markers). Saved indexes carrying the old value will be rebuilt.
    expect(describeHoloEmbedEncoderConfig().fingerprint).toBe('he1-5e173182');
    expect(new HoloEmbedEncoder().configFingerprint).toBe('he1-5e173182');
  });

  it('gives a different fingerprint to a different configuration', () => {
    expect(new HoloEmbedEncoder({ structuralWeight: 0.6 }).configFingerprint).not.toBe(
      new HoloEmbedEncoder({ structuralWeight: 0.12 }).configFingerprint
    );
    expect(new HoloEmbedEncoder({ weightSemanticAliases: false }).configFingerprint).not.toBe(
      new HoloEmbedEncoder().configFingerprint
    );
  });
});
