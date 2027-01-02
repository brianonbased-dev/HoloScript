/** Documents in other languages: small words, endings and joined words. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { placesByHouse } from '../house-search';
import { askedWords } from '../is-it-here';
import { asksTwo, carrying, languageOf, partsOf, rootsIn } from '../HybridRetrieval';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

it('tells the language of a question by its small words, and leaves English alone', () => {
  expect(languageOf('Wie lange ist die Kündigungsfrist für meine Wohnung?')).toBe('de');
  expect(languageOf('Hoe lang is de opzegtermijn van mijn huis?')).toBe('nl');
  expect(languageOf('Combien de jours de vacances est-ce que je peux prendre ?')).toBe('fr');
  expect(languageOf('¿Cuándo me devuelven la fianza del piso?')).toBe('es');
  expect(languageOf('Quando mi restituiscono la cauzione della casa?')).toBe('it');
  expect(languageOf('Quanto tempo tenho para devolver as chaves?')).toBe('pt');
  for (const english of [
    'how does the die casting run as a job',
    'where is the war file made for the web app',
    'what happens when a man has no key',
    'den and hall lights',
    'den lights',
    'getUserById',
  ])
    expect(languageOf(english)).toBeUndefined();
});

it('sees when a question asks for two things', () => {
  for (const two of [
    'How long is the trial, and who decides?',
    'what does it cost and until when can I cancel',
    'Wie lange dauert die Probezeit, und mit welcher Frist kann ich kündigen?',
    'Combien ça coûte et quand faut-il payer ?',
    '¿Cuánto cuesta y cuándo se paga?',
    'Who do I tell, and am I allowed to bring a guest?',
    'Wer trägt die Kosten, und hat ein Mieter das Recht zu kündigen?',
    '¿Qué plazo hay, y con cuántos días de antelación avisan?',
    'what is the difference between a pass and a ticket',
    'what are the differences between a pass and a ticket',
    'is the day rate lower compared to the weekly one',
    'Welcher Unterschied besteht zwischen Urlaub und Ruhetag?',
    '¿Qué pasa con la fianza frente a la señal?',
  ])
    expect(asksTwo(two), two).toBe(true);
  for (const one of [
    'how much are bread and butter',
    'who pays for travel and meals',
    'where do I leave my coat and hat at work',
    'are there different versions of the form',
    'is it open and warm',
    'where are the handbook and wholesale prices',
    'Wie teuer sind Brot und Butter?',
  ])
    expect(asksTwo(one), one).toBe(false);
});

it('takes a German noun for a word, and an English capital for a name', () => {
  const names = (query: string): string[] =>
    askedWords(query)
      .filter(({ isName }) => isName)
      .map(({ word }) => word);
  expect(names('Wie viel Urlaub habe ich im ersten Jahr?')).toEqual([]);
  expect(names('Wie viel zahlt die AOK für meine Brille?')).toEqual(['AOK']);
  expect(names('does the plan from Aetna cover glasses')).toEqual(['Aetna']);
});

it('drops small words and endings, and finds the words that joined words are made of', () => {
  expect(carrying('de', 'Wann bekomme ich meinen Urlaub?')).toEqual(rootsIn('de', 'Urlaubes'));
  expect(rootsIn(undefined, 'Kündigungen')).toEqual(rootsIn(undefined, 'kündigungen'));
  const known = new Set(['urlaub', 'frist']);
  const isKnown = (word: string): boolean => known.has(word);
  expect(partsOf('de', 'resturlaub', isKnown)).toEqual(['urlaub']);
  expect(partsOf('de', 'urlaubsfrist', isKnown)).toEqual(['urlaub', 'frist']);
  expect(partsOf('fr', 'resturlaub', isKnown)).toEqual([]);
  expect(partsOf(undefined, 'resturlaub', isKnown)).toEqual([]);
});

describe('a folder of documents in German', () => {
  const folder = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-language-'));
    made.push(root);
    const files: Record<string, string> = {
      'ruhe.md':
        '# Erholung\n\nDer Erholungsurlaub beträgt 24 Werktage.\n\n' +
        '# Übertragung\n\nWas übrig bleibt, verfällt Ende März.',
      'zins.md': '# Geld\n\nDie Miete ist am dritten Werktag fällig. Kinder wohnen umsonst.',
      'hund.md': '# Tiere\n\nHunde brauchen eine Erlaubnis. Wann und wie viel, das sagt der Wirt.',
    };
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, name), text);
    }
    return (query: string, onDoubt?: () => void) =>
      placesByHouse(
        root,
        Object.keys(files),
        query,
        5,
        false,
        undefined,
        undefined,
        false,
        undefined,
        onDoubt
      );
  };

  it('finds a word inside a joined word, and a joined word by its parts', async () => {
    const ask = folder();
    const [first] = await ask('Wie viel Urlaub bekomme ich?');
    expect(first).toMatchObject({ file: 'ruhe.md', line: 1 });
    const [joined] = await ask('Was ist mit meinem Resturlaub?');
    expect(joined.file).toBe('ruhe.md');
  });

  it('doubts a joined word that is only known in part', async () => {
    const isDoubted = async (query: string): Promise<boolean> => {
      let isDoubtful = false;
      const found = await folder()(query, () => (isDoubtful = true));
      return found.length === 0 || isDoubtful;
    };
    expect(await isDoubted('Wann ist die Miete fällig?')).toBe(false);
    expect(await isDoubted('Was ist mit dem Weihnachtsgeld?')).toBe(true);
  });

  it('finds another ending of the same word', async () => {
    const ask = folder();
    // First in English: the files must be read again for German endings.
    await ask('is a dog allowed in the house');
    const [first] = await ask('Was ist mit der Wohnung?');
    expect(first.file).toBe('zins.md');
  });
});
