/**
 * Golden first: a new word has a golden scene, or this fails and says which word and what is missing.
 *
 * The order for a new word is: write the small program and its right answer, have another AI family
 * agree to the pair, then build until the program gives that answer.
 *
 * WHERE THE LIST OF WORDS COMES FROM. There is no one list of the new words in the code: the reader
 * knows each by a line of its own. The place every new word does have is its page in docs/proposals,
 * so the pages are the list, and nothing here names a word a second time. A scene says in its first
 * lines which page it is for and which words that page adds:
 *
 *     // For docs/proposals/heat.md: temperature, stays_at, clock
 *     // For docs/proposals/change-a-part.md: no new word
 *
 * WHAT FAILS.
 *  - A page that no scene is for, unless it is on the list of known gaps (new-words/known-gaps.json).
 *  - A scene whose program never says a word it claims, or which claims a word its page never says,
 *    or which is for a page there is none of.
 *  - A built scene with no saved answer.
 *  - A page added to the known gaps. That list was fixed on the day the rule began and may only
 *    shrink. A page on it that has got a scene has to come off it.
 *
 * A word that is agreed but not built keeps its pair in new-words/proposed (see the README there).
 * A pair that nobody has agreed to yet may wait there too, but it does not count: its page stays a
 * known gap, or fails, until the answer says "Agreed by:" and names who.
 *
 * WHAT THIS CANNOT SEE. A word put into the reader with no page in docs/proposals at all. Nothing in
 * the code lists the words, so nothing can be compared; the review of the change has to catch that.
 * Nor does it prove the code acts on a word: the golden test beside this one does that, by saving what
 * each scene becomes with the word and without it.
 *
 * WHERE IT RUNS. With core's tests: `pnpm test` in packages/core, and the whole-suite run the push
 * gate asks for when packages/core has changed. It does not run on a push that changes only
 * docs/proposals, and not at commit time.
 */
import { describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..', '..', '..', '..');

/** Where everything the rule reads is. A test of the rule itself points this at a copy with a fault planted in it. */
interface Places {
  pages: string;
  scenes: string;
  saved: string;
  proposed: string;
  gaps: string;
}

const REAL: Places = {
  pages: join(REPO, 'docs', 'proposals'),
  scenes: join(HERE, 'new-words', 'scenes'),
  saved: join(HERE, 'new-words', 'saved'),
  proposed: join(HERE, 'new-words', 'proposed'),
  gaps: join(HERE, 'new-words', 'known-gaps.json'),
};

/**
 * The pages that had no golden scene on the day the rule began (2026-12-31). The list of known gaps
 * may hold these and no other, so a page cannot be added to it quietly: it would have to be added
 * here too, in the test, where a reviewer sees it. Take a name out when its page gets a scene.
 */
const GAPS_WHEN_THE_RULE_BEGAN = ['EXTENDED_GEOMETRIES_PROPOSAL.md', 'ask-first.md', 'decay.md', 'first-visit-workspace.md'];

const FOR = /^\/\/ For docs\/proposals\/([^:\s]+):\s*(.+?)\s*$/;
const NO_NEW_WORD = 'no new word';

interface Claim {
  scene: string;
  built: boolean;
  page: string;
  words: string[];
  /** The program without its comments, in which a claimed word has to be said. */
  program: string;
  /** False for a pair that waits and that nobody has agreed to yet. */
  agreed?: boolean;
}

const holoIn = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.holo')).sort() : []);
const withoutComments = (text: string): string => text.split('\n').map((line) => line.replace(/\/\/.*$/, '')).join('\n');
const escaped = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether `text` says `word` as a whole word: `way` is not said by `always`. */
const says = (text: string, word: string): boolean => new RegExp(`(^|[^A-Za-z0-9_])${escaped(word)}($|[^A-Za-z0-9_])`).test(text);

function claimsIn(folder: string, built: boolean): { claims: Claim[]; faults: string[] } {
  const claims: Claim[] = [];
  const faults: string[] = [];
  for (const file of holoIn(folder)) {
    const text = readFileSync(join(folder, file), 'utf8').replace(/\r\n/g, '\n');
    const lines = text.split('\n').map((line) => FOR.exec(line)).filter((found): found is RegExpExecArray => found !== null);
    if (lines.length === 0) {
      faults.push(`${file} does not say which page it is for: begin it with "// For docs/proposals/<page>.md: <the new words>" (or ": ${NO_NEW_WORD}")`);
    }
    for (const [, page, list] of lines) {
      const words = list === NO_NEW_WORD ? [] : list.split(',').map((word) => word.trim()).filter(Boolean);
      claims.push({ scene: file, built, page, words, program: withoutComments(text) });
    }
  }
  return { claims, faults };
}

/** What is wrong, one plain line each. Nothing wrong is an empty list. */
function goldenFirstFaults(at: Places): string[] {
  const faults: string[] = [];
  const pages = existsSync(at.pages) ? readdirSync(at.pages).filter((file) => file.endsWith('.md') && !file.startsWith('_')).sort() : [];
  const built = claimsIn(at.scenes, true);
  const waiting = claimsIn(at.proposed, false);
  const claims = [...built.claims, ...waiting.claims];
  faults.push(...built.faults, ...waiting.faults);

  /** Pages a pair is drafted for that no other family has agreed to. A draft is not a golden scene. */
  const drafted = new Set<string>();
  for (const claim of claims) {
    const { scene, built: isBuilt, page, words, program } = claim;
    if (!pages.includes(page)) {
      faults.push(`${scene} says it is for docs/proposals/${page}, and there is no such page`);
      continue;
    }
    const pageText = readFileSync(join(at.pages, page), 'utf8');
    for (const word of words) {
      const bare = word.replace(/^@/, '');
      if (!says(program, word)) faults.push(`${scene} is the golden scene of "${word}" (docs/proposals/${page}) and its program never says "${word}"`);
      if (!says(pageText, bare)) faults.push(`${scene} claims the word "${word}" for docs/proposals/${page}, and that page never says "${bare}"`);
    }
    const name = scene.slice(0, -'.holo'.length);
    if (isBuilt && !existsSync(join(at.saved, `${name}.golden.json`))) {
      faults.push(`${scene} has no saved answer (new-words/saved/${name}.golden.json), so nothing holds it to a right answer`);
    }
    if (!isBuilt) {
      const answer = existsSync(join(at.proposed, `${name}.answer.md`)) ? readFileSync(join(at.proposed, `${name}.answer.md`), 'utf8') : '';
      if (!answer.trim()) {
        faults.push(`${scene} waits in new-words/proposed with no right answer beside it: write ${name}.answer.md, and say who agreed to it`);
      } else if (!/^Agreed by:\s*(?!nobody\b)\S/im.test(answer)) {
        drafted.add(page);
        claim.agreed = false;
      }
    }
  }

  const gaps: Array<{ page?: string; why?: string }> = existsSync(at.gaps) ? JSON.parse(readFileSync(at.gaps, 'utf8')) : [];
  const covered = new Set(claims.filter(({ agreed }) => agreed !== false).map(({ page }) => page));
  for (const { page, why } of gaps) {
    if (!page || !GAPS_WHEN_THE_RULE_BEGAN.includes(page)) {
      faults.push(`"${page}" was added to the known gaps. That list may only shrink: a new word needs its golden scene, not a place on the list`);
    } else if (!why?.trim()) {
      faults.push(`the known gap "${page}" does not say why it has no golden scene`);
    } else if (covered.has(page)) {
      faults.push(`docs/proposals/${page} has a golden scene now: take it off the known gaps, and out of GAPS_WHEN_THE_RULE_BEGAN`);
    }
  }
  const gapPages = new Set(gaps.map(({ page }) => page));
  for (const page of pages) {
    if (!covered.has(page) && !gapPages.has(page) && drafted.has(page)) {
      faults.push(`docs/proposals/${page} has a golden pair that nobody has agreed to. Another AI family has to agree: then write "Agreed by: <who>, <when>" in its answer`);
    } else if (!covered.has(page) && !gapPages.has(page)) {
      faults.push(
        `docs/proposals/${page} has no golden scene. Missing: a small program in new-words/scenes (built) or new-words/proposed (agreed, not built) that begins "// For docs/proposals/${page}: <its new words>", with its right answer. Golden first: write the pair, have another AI family agree, then build`
      );
    }
  }
  return faults;
}

/** A small copy of the real places with one page, one scene and its answer, to plant a fault in. */
function smallCopy(): Places & { remove: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'golden-first-'));
  const at: Places = {
    pages: join(root, 'pages'),
    scenes: join(root, 'scenes'),
    saved: join(root, 'saved'),
    proposed: join(root, 'proposed'),
    gaps: join(root, 'known-gaps.json'),
  };
  for (const folder of [at.pages, at.scenes, at.saved, at.proposed]) mkdirSync(folder, { recursive: true });
  cpSync(join(REAL.pages, 'cut.md'), join(at.pages, 'cut.md'));
  cpSync(join(REAL.scenes, 'cut-jar.holo'), join(at.scenes, 'cut-jar.holo'));
  cpSync(join(REAL.saved, 'cut-jar.golden.json'), join(at.saved, 'cut-jar.golden.json'));
  writeFileSync(at.gaps, '[]\n');
  return { ...at, remove: () => rmSync(root, { recursive: true, force: true }) };
}

describe('golden first: every new word has a golden scene', () => {
  it('holds for the pages, scenes and known gaps there are', () => {
    expect(goldenFirstFaults(REAL)).toEqual([]);
  });

  it('the known gaps are no more than on the day the rule began', () => {
    const gaps: Array<{ page: string }> = JSON.parse(readFileSync(REAL.gaps, 'utf8'));
    expect(gaps.length).toBeLessThanOrEqual(GAPS_WHEN_THE_RULE_BEGAN.length);
  });

  describe('the rule itself, with a fault planted in a small copy', () => {
    it('finds nothing wrong in the copy as it is', () => {
      const at = smallCopy();
      try {
        expect(goldenFirstFaults(at)).toEqual([]);
      } finally {
        at.remove();
      }
    });

    it('a new word with no golden scene fails, and says which and what is missing', () => {
      const at = smallCopy();
      try {
        writeFileSync(join(at.pages, 'fold.md'), '# Fold: a sheet bends along a line\n\nOne new word, `fold`.\n');
        const faults = goldenFirstFaults(at);
        expect(faults).toHaveLength(1);
        expect(faults[0]).toContain('docs/proposals/fold.md has no golden scene');
        expect(faults[0]).toContain('// For docs/proposals/fold.md:');
      } finally {
        at.remove();
      }
    });

    it('a golden scene that never uses its word fails', () => {
      const at = smallCopy();
      try {
        const scene = join(at.scenes, 'cut-jar.holo');
        const lines = readFileSync(scene, 'utf8').split('\n');
        writeFileSync(scene, lines.filter((line) => FOR.test(line) || !says(line.replace(/\/\/.*$/, ''), 'cut')).join('\n'));
        expect(goldenFirstFaults(at)).toEqual(['cut-jar.holo is the golden scene of "cut" (docs/proposals/cut.md) and its program never says "cut"']);
      } finally {
        at.remove();
      }
    });

    it('a word quietly added to the known gaps fails', () => {
      const at = smallCopy();
      try {
        writeFileSync(join(at.pages, 'fold.md'), '# Fold\n\nOne new word, `fold`.\n');
        writeFileSync(at.gaps, JSON.stringify([{ page: 'fold.md', why: 'later' }]));
        const faults = goldenFirstFaults(at);
        expect(faults).toHaveLength(1);
        expect(faults[0]).toContain('"fold.md" was added to the known gaps');
      } finally {
        at.remove();
      }
    });

    it('a built scene with no saved answer fails', () => {
      const at = smallCopy();
      try {
        rmSync(join(at.saved, 'cut-jar.golden.json'));
        expect(goldenFirstFaults(at)).toEqual(['cut-jar.holo has no saved answer (new-words/saved/cut-jar.golden.json), so nothing holds it to a right answer']);
      } finally {
        at.remove();
      }
    });

    it('a scene for a page there is none of fails, and so does a word its page never says', () => {
      const at = smallCopy();
      try {
        const scene = join(at.scenes, 'cut-jar.holo');
        const text = readFileSync(scene, 'utf8');
        writeFileSync(scene, text.replace('// For docs/proposals/cut.md: cut', '// For docs/proposals/cut.md: cut, hinge\n// For docs/proposals/slice.md: cut'));
        expect(goldenFirstFaults(at)).toEqual([
          'cut-jar.holo is the golden scene of "hinge" (docs/proposals/cut.md) and its program never says "hinge"',
          'cut-jar.holo claims the word "hinge" for docs/proposals/cut.md, and that page never says "hinge"',
          'cut-jar.holo says it is for docs/proposals/slice.md, and there is no such page',
        ]);
      } finally {
        at.remove();
      }
    });

    it('a pair that waits to be built counts, once its right answer is beside it and another family has agreed', () => {
      const at = smallCopy();
      try {
        writeFileSync(join(at.pages, 'fold.md'), '# Fold\n\nOne new word, `fold`.\n');
        writeFileSync(join(at.proposed, 'fold-sheet.holo'), '// For docs/proposals/fold.md: fold\ncomposition "Sheet" { object "Paper" { fold: 90 } }\n');
        expect(goldenFirstFaults(at)).toEqual(['fold-sheet.holo waits in new-words/proposed with no right answer beside it: write fold-sheet.answer.md, and say who agreed to it']);
        writeFileSync(join(at.proposed, 'fold-sheet.answer.md'), 'Agreed by: nobody yet.\n\nThe paper is two flat halves at a right angle.\n');
        expect(goldenFirstFaults(at)).toEqual(['docs/proposals/fold.md has a golden pair that nobody has agreed to. Another AI family has to agree: then write "Agreed by: <who>, <when>" in its answer']);
        writeFileSync(join(at.proposed, 'fold-sheet.answer.md'), 'Agreed by: Gemini, 2027-01-02.\n\nThe paper is two flat halves at a right angle.\n');
        expect(goldenFirstFaults(at)).toEqual([]);
      } finally {
        at.remove();
      }
    });
  });
});
