/**
 * validate_holoscript says what each number with a unit was read as, in the words of `holoscript validate`.
 * The reader of amounts is off until the release, so it is handed in here.
 */
import { describe, expect, it, vi } from 'vitest';
import * as amounts from '@holoscript/meaning/amounts';

vi.mock('@holoscript/core', async (original) => {
  const core = await original<typeof import('@holoscript/core')>();
  const validateCanonicalSource: typeof core.validateCanonicalSource = (request, needs) =>
    core.validateCanonicalSource({ readAmounts: amounts, ...request }, needs);
  return { ...core, validateCanonicalSource };
});
import { handleTool } from '../handlers';

const validate = async (inside: string) =>
  (await handleTool('validate_holoscript', { code: `composition "C" {\n${inside}\n}`, format: 'holo' })) as {
    valid: boolean;
    amounts?: string[];
    summary: string;
    errors: { code?: string }[];
  };

describe('validate_holoscript: amounts', () => {
  it('lists them, with how far off and where from', async () => {
    const said = await validate('object "A" { mass: 520 lb ± 5 source "weigh tape" amounts { calves: 0 } }');
    expect(said).toMatchObject({ valid: true, summary: 'Valid HoloScript code' });
    expect(said.amounts).toEqual([
      'Amounts in this scene: 1',
      expect.stringMatching(/^ {2}A mass {2}520 lb ± 5 {2}read as 235\.868 kg, between \d+\.\d+ and \d+\.\d+ kg; /),
      '    source: weigh tape',
      'Plain numbers, no unit: A calves 0',
    ]);
  });

  it('gives no list with an error, nor where there is none', async () => {
    const wrong = await validate('object "A" { mass: 520 pounds amounts { calves: 0 } }');
    expect(wrong).toMatchObject({ valid: false, errors: [{ code: 'HS1021' }] });
    expect(wrong).not.toHaveProperty('amounts');
    expect(await validate('object "A" { mass: 5 }')).not.toHaveProperty('amounts');
  });

  it('does not call a warning about a number an unknown trait', async () => {
    expect((await validate('object "A" @physics(mass: 300000) { }')).summary).toBe('Valid with 1 warning(s) — review them');
    expect((await validate('object "A" @nope_xyz { }')).summary).toMatch(/review unknown traits$/);
  });
});
