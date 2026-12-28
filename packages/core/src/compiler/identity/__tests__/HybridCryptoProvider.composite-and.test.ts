/**
 * Composite verify policy: BOTH Ed25519 and ML-DSA-65 must pass.
 *
 * These tests encode the require-both rule. On unpatched main the overall
 * `valid` flag is an OR, so the key cases (valid Ed25519 + invalid or
 * missing ML-DSA) fail these assertions.
 */

import { describe, it, expect } from 'vitest';
import {
  type ICryptoProvider,
  type CryptoKeyPair,
  type SignatureAlgorithm,
  type CompositeSignature,
  Ed25519CryptoProvider,
  HybridCryptoProvider,
} from '../HybridCryptoProvider';

class MockMlDsa65Provider implements ICryptoProvider {
  private readonly failVerify: boolean;

  constructor(options?: { failVerify?: boolean }) {
    this.failVerify = options?.failVerify === true;
  }

  async generateKeyPair(kid?: string): Promise<CryptoKeyPair> {
    const { createHash, randomBytes } = await import('crypto');
    const secret = randomBytes(32).toString('base64');
    const pubKey = createHash('sha256').update(secret).digest('base64');
    return {
      publicKey: pubKey,
      privateKey: secret,
      kid: kid || `ml-dsa-65#${Date.now()}`,
      algorithm: 'ml-dsa-65',
    };
  }

  async sign(message: Uint8Array, privateKey: string): Promise<string> {
    const { createHmac } = await import('crypto');
    return createHmac('sha256', privateKey).update(Buffer.from(message)).digest('base64');
  }

  async verify(_message: Uint8Array, signature: string, _publicKey: string): Promise<boolean> {
    if (this.failVerify) return false;
    return signature.length > 0;
  }

  getAlgorithm(): SignatureAlgorithm {
    return 'ml-dsa-65';
  }
}

const enc = (s: string) => new TextEncoder().encode(s);

describe('HybridCryptoProvider.verifyComposite — require both halves', () => {
  it('fails when Ed25519 is valid and ML-DSA is invalid', async () => {
    const hybrid = new HybridCryptoProvider(
      new Ed25519CryptoProvider(),
      new MockMlDsa65Provider({ failVerify: true })
    );
    const keyPair = await hybrid.generateHybridKeyPair();
    const message = enc('valid-ed25519-invalid-mldsa');
    const composite = await hybrid.signComposite(message, keyPair);

    const result = await hybrid.verifyComposite(message, composite, keyPair);

    // Key policy assertion first: OR would pass this case; AND must fail it.
    expect(result.valid).toBe(false);
    expect(result.classicalValid).toBe(true);
    expect(result.pqValid).toBe(false);
    expect(result.ed25519).toBe('pass');
    expect(result.mldsa).toBe('fail');
    expect(result.error).toBeTruthy();
  });

  it('fails when Ed25519 is invalid and ML-DSA is valid', async () => {
    const hybrid = new HybridCryptoProvider(
      new Ed25519CryptoProvider(),
      new MockMlDsa65Provider()
    );
    const keyPair = await hybrid.generateHybridKeyPair();
    const message = enc('invalid-ed25519-valid-mldsa');
    const composite = await hybrid.signComposite(message, keyPair);
    const tampered: CompositeSignature = {
      ...composite,
      classicalSignature: 'AAAA' + composite.classicalSignature.slice(4),
    };

    const result = await hybrid.verifyComposite(message, tampered, keyPair);

    expect(result.valid).toBe(false);
    expect(result.classicalValid).toBe(false);
    expect(result.pqValid).toBe(true);
    expect(result.ed25519).toBe('fail');
    expect(result.mldsa).toBe('pass');
    expect(result.error).toBeTruthy();
  });

  it('passes only when both Ed25519 and ML-DSA are valid', async () => {
    const hybrid = new HybridCryptoProvider(
      new Ed25519CryptoProvider(),
      new MockMlDsa65Provider()
    );
    const keyPair = await hybrid.generateHybridKeyPair();
    const message = enc('both-valid');
    const composite = await hybrid.signComposite(message, keyPair);

    const result = await hybrid.verifyComposite(message, composite, keyPair);

    expect(result.valid).toBe(true);
    expect(result.classicalValid).toBe(true);
    expect(result.pqValid).toBe(true);
    expect(result.ed25519).toBe('pass');
    expect(result.mldsa).toBe('pass');
    expect(result.error).toBeUndefined();
  });

  it('fails when the ML-DSA half is missing, even if Ed25519 verifies', async () => {
    const hybrid = new HybridCryptoProvider(
      new Ed25519CryptoProvider(),
      new MockMlDsa65Provider()
    );
    const keyPair = await hybrid.generateHybridKeyPair();
    const message = enc('missing-pq-half');
    const composite = await hybrid.signComposite(message, keyPair);
    const classicalOnly: CompositeSignature = {
      ...composite,
      pqSignature: undefined,
    };

    const result = await hybrid.verifyComposite(message, classicalOnly, keyPair);

    expect(result.valid).toBe(false);
    expect(result.classicalValid).toBe(true);
    expect(result.pqValid).toBeNull();
    expect(result.ed25519).toBe('pass');
    expect(result.mldsa).toBe('fail');
    expect(result.error).toMatch(/missing|ML-DSA|both/i);
  });

  it('fails when there is no PQ provider, even if Ed25519 verifies', async () => {
    const hybrid = new HybridCryptoProvider(new Ed25519CryptoProvider());
    const keyPair = await hybrid.generateHybridKeyPair();
    const message = enc('no-pq-provider');
    const composite = await hybrid.signComposite(message, keyPair);

    const result = await hybrid.verifyComposite(message, composite, keyPair);

    expect(result.valid).toBe(false);
    expect(result.classicalValid).toBe(true);
    expect(result.pqValid).toBeNull();
    expect(result.ed25519).toBe('pass');
    expect(result.mldsa).toBe('fail');
    expect(result.error).toBeTruthy();
  });
});
