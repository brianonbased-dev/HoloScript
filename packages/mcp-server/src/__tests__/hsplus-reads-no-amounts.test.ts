/**
 * Case C26 of the amounts design: text known to be `.hsplus` is never read with amounts, whatever the
 * default is. The scene reader stands in here with its release default, amounts on, and every use of it
 * on `.hsplus` text has to say `readAmounts: false`.
 */
import fs from 'fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, generate } = vi.hoisted(() => ({ calls: [] as unknown[], generate: vi.fn() }));
vi.mock('@holoscript/core', async (original) => {
  const core = await original<typeof import('@holoscript/core')>();
  const parseHolo: typeof core.parseHolo = (source: string, options?: { readAmounts?: unknown }) => {
    calls.push(options?.readAmounts);
    return core.parseHolo(source, options);
  };
  return { ...core, parseHolo };
});
vi.mock('@holoscript/llm-provider', async (original) => ({
  ...(await original<typeof import('@holoscript/llm-provider')>()),
  createProviderManager: vi.fn(() => ({
    getRegisteredProviders: () => ['bitnet'],
    getProvider: () => ({
      generateHoloScript: (req: { prompt: string }) => generate(req),
    }),
  })),
}));
import { generateObjectForMCP, generateSceneForMCP } from '../generators';
import { loadNativeAgentCompositions } from '../holomesh/agent/loader';

const code = 'composition "A" {\n  object "B" {\n    position: [0, 1, 0]\n  }\n}';

describe('.hsplus text in the tools', () => {
  beforeEach(() => {
    calls.length = 0;
    generate.mockResolvedValue({ code, provider: 'bitnet', detectedTraits: [] });
  });
  afterEach(() => void vi.restoreAllMocks());

  it('what the AI wrote: as a scene where one was asked for, and else without amounts', async () => {
    await generateSceneForMCP('a box');
    expect(calls).toEqual([undefined]);
    calls.length = 0;
    await generateObjectForMCP('a box', { format: 'hsplus' } as never);
    expect(calls).toEqual([false]);
  });

  it('the agents written in .hsplus files', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true);
    vi.spyOn(fs, 'readFileSync').mockReturnValue(code);
    loadNativeAgentCompositions();
    expect(new Set(calls)).toEqual(new Set([false]));
  });
});
