/** `holoscript holoabsorb meaning [on [folder] | off]`: search by meaning, for whoever asks for it. */

const USE = 'Use: holoscript holoabsorb meaning [on [folder] | off]';

export interface MeaningSwitch {
  meaningState(): string;
  turnMeaningOn(options: {
    from?: string;
    onProgress?: (bytes: number, all: number) => void;
  }): Promise<{ folder: string; fetched: number }>;
  turnMeaningOff(): { folder: string; keptBytes: number };
}

/** Says everything in plain words, and returns whether it worked. */
export async function runMeaning(
  words: string[],
  load: () => Promise<MeaningSwitch>,
  say: (line: string) => void,
  env: Record<string, string | undefined> = process.env
): Promise<boolean> {
  const [what, from, more] = words;
  if (
    more !== undefined ||
    (from !== undefined && what !== 'on') ||
    !['on', 'off', undefined].includes(what)
  ) {
    say(USE);
    return false;
  }
  const meaning = await load();
  if (what === undefined) {
    say(`Search by meaning is ${meaning.meaningState()}.`);
    return true;
  }
  const mb = (bytes: number): number => Math.round(bytes / 1e6);
  if (what === 'off') {
    const { folder, keptBytes } = meaning.turnMeaningOff();
    say('Search by meaning is now off. HoloAbsorb searches by words.');
    if (keptBytes > 0)
      say(
        `The model stays on your disk (${mb(keptBytes)} MB), so "on" is quick. To free the room, delete ${folder}`
      );
    return warnAboutVariable(env, say);
  }
  let told = -1;
  try {
    say(
      from
        ? `Taking the language model from ${from} ...`
        : 'Getting the language model ready. The first time this downloads 135 MB ...'
    );
    const { fetched } = await meaning.turnMeaningOn({
      from,
      onProgress: (bytes, all) => {
        const tenth = Math.floor((bytes / all) * 10);
        if (tenth > told) say(`  ${(told = tenth) * 10}%`);
      },
    });
    say('');
    say('Search by meaning is now ON. It was tried just now, and it works.');
    say(
      fetched > 0
        ? `  ${from ? 'Copied' : 'Downloaded'}: ${mb(fetched)} MB, once.`
        : '  The model was already here.'
    );
    say('  Your documents and questions stay on this computer.');
    say('  Answers take about a second longer. The first one after a start can take ten.');
    say('  To turn it off: holoscript holoabsorb meaning off');
  } catch (err) {
    say('');
    say(
      `It did not work, and nothing was changed: ${err instanceof Error ? err.message : String(err)}.`
    );
    if (!from) {
      say('  Try again later: what was already downloaded is kept.');
      say('  Without internet: holoscript holoabsorb meaning on <folder that holds the model>');
    }
    return false;
  }
  return warnAboutVariable(env, say);
}

/** The variable wins over the switch, and a switch that does nothing would be a riddle. */
function warnAboutVariable(
  env: Record<string, string | undefined>,
  say: (line: string) => void
): boolean {
  if (env.ABSORB_LANGUAGE_MODEL === undefined) return true;
  say('');
  say(
    'But here the setting ABSORB_LANGUAGE_MODEL decides instead. Remove it, or this switch does nothing.'
  );
  return false;
}
