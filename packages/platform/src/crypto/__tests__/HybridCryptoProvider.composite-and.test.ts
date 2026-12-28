/**
 * Platform HybridCryptoProvider: composite verify must require BOTH halves.
 * Default on main is already AND (requireBoth defaults to true). These tests
 * lock that policy and close the requireBoth:false OR fallback.
 */

import { describe, it, expect } from 'vitest';
import { HybridCryptoProvider } from '../HybridCryptoProvider';

const enc = (s: string) => new TextEncoder().encode(s);

describe('platform HybridCryptoProvider.verify — require both halves', () => {
  it('fails when Ed25519 is valid and ML-DSA is invalid', async () => {
    const provider = new HybridCryptoProvider();
    const keyPair = await provider.generateSigningKeyPair();
    const message = enc('valid-ed25519-invalid-mldsa');
    const sig = await provider.sign(message, keyPair);
    const tampered = { ...sig, pqSignature: sig.pqSignature.slice(0, -4) + 'AAAA' };

    const result = await provider.verify(message, tampered, {
      classicalPublicKey: keyPair.classicalPublicKey,
      pqPublicKey: keyPair.pqPublicKey,
    });

    expect(result.classicalValid).toBe(true);
    expect(result.pqValid).toBe(false);
    expect(result.valid).toBe(false);
  });

  it('fails when Ed25519 is invalid and ML-DSA is valid', async () => {
    const provider = new HybridCryptoProvider();
    const keyPair = await provider.generateSigningKeyPair();
    const message = enc('invalid-ed25519-valid-mldsa');
    const sig = await provider.sign(message, keyPair);
    const tampered = { ...sig, classicalSignature: sig.classicalSignature.slice(0, -4) + 'AAAA' };

    const result = await provider.verify(message, tampered, {
      classicalPublicKey: keyPair.classicalPublicKey,
      pqPublicKey: keyPair.pqPublicKey,
    });

    expect(result.classicalValid).toBe(false);
    expect(result.pqValid).toBe(true);
    expect(result.valid).toBe(false);
  });

  it('does not honor requireBoth:false as an OR escape', async () => {
    const provider = new HybridCryptoProvider({ requireBoth: false });
    const keyPair = await provider.generateSigningKeyPair();
    const message = enc('requireBoth-false-must-still-and');
    const sig = await provider.sign(message, keyPair);
    const tampered = { ...sig, pqSignature: sig.pqSignature.slice(0, -4) + 'AAAA' };

    const result = await provider.verify(message, tampered, {
      classicalPublicKey: keyPair.classicalPublicKey,
      pqPublicKey: keyPair.pqPublicKey,
    });

    expect(result.classicalValid).toBe(true);
    expect(result.pqValid).toBe(false);
    expect(result.valid).toBe(false);
  });
});
