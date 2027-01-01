import { describe, expect, it } from 'vitest';
import { parseArgs } from '../args';
import { runMeaning, type MeaningSwitch } from '../commands/meaning';

const run = async (words: string[], own: Partial<MeaningSwitch> = {}, env = {}) => {
  const said: string[] = [];
  const froms: Array<string | undefined> = [];
  const meaning: MeaningSwitch = {
    meaningState: () => 'off',
    turnMeaningOn: async ({ from, onProgress }) => {
      froms.push(from);
      for (let bytes = 0; bytes <= 100; bytes++) onProgress?.(bytes, 100);
      return { folder: '/home/model', fetched: 135e6 };
    },
    turnMeaningOff: () => ({ folder: '/home/model', keptBytes: 135e6 }),
    ...own,
  };
  const ok = await runMeaning(
    words,
    async () => meaning,
    (line) => said.push(line),
    env
  );
  return { ok, text: said.join('\n'), froms };
};

describe('holoscript holoabsorb meaning', () => {
  it('reads the words after holoabsorb, also a folder that is called like a command', () => {
    expect(parseArgs(['holoabsorb', 'meaning', 'on', 'build'])).toMatchObject({
      command: 'holoabsorb',
      args: ['meaning', 'on', 'build'],
    });
  });

  it('turns it on and says what happened in plain words', async () => {
    const { ok, text, froms } = await run(['on']);
    expect(ok).toBe(true);
    expect(froms).toEqual([undefined]);
    expect(text).toMatch(/now ON\. It was tried/);
    expect(text).toContain('Downloaded: 135 MB, once.');
    expect(text.match(/%/g)).toHaveLength(11);
  });

  it('takes the model from a folder', async () => {
    const { text, froms } = await run(['on', '/stick']);
    expect(froms).toEqual(['/stick']);
    expect(text).toContain('Copied: 135 MB');
    expect(text).not.toContain('ownload');
  });

  it('says why it did not work, and never that it is on', async () => {
    const turnMeaningOn = async () => {
      throw new Error('the connection went silent');
    };
    const { ok, text } = await run(['on'], { turnMeaningOn });
    expect(ok).toBe(false);
    expect(text).toContain('nothing was changed: the connection went silent.');
    expect(text).not.toContain('now ON');
  });

  it('turns it off, and tells how it stands', async () => {
    expect((await run(['off'])).text).toMatch(/now off[^]*135 MB[^]*delete \/home\/model/);
    expect(await run([])).toMatchObject({ ok: true, text: 'Search by meaning is off.' });
  });

  it.each([['on'], ['off']])('says so when the variable makes "%s" do nothing', async (word) => {
    const { ok, text } = await run([word], {}, { ABSORB_LANGUAGE_MODEL: '' });
    expect(ok).toBe(false);
    expect(text).toContain('ABSORB_LANGUAGE_MODEL decides instead');
  });

  it.each([[['maybe']], [['off', 'x']], [['on', 'a', 'b']]])(
    'explains itself after %j',
    async (words) => {
      expect(await run(words)).toMatchObject({ ok: false, froms: [] });
    }
  );
});
