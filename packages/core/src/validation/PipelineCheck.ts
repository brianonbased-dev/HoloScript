/**
 * Is a `pipeline` with sources, steps and sinks written so that all of it is read?
 *
 * `parsePipeline` looks for what it knows and passes over the rest in silence: a step whose name is
 * misspelled, a bracket that never closes, a line it cannot read. That is right for a reader and
 * wrong for a check. So this goes over every statement, and names each one that would be lost, at
 * its own line. What a stage may say is still for `parsePipeline`, whose errors are added.
 */

import { endOfText, parsePipeline } from '../parser/PipelineParser';
import { readMapping } from '../parser/PipelineConditions';
import { lostAfter } from '../parser/lostAfterNumber';

export interface PipelineFinding {
  severity: 'error' | 'warning';
  message: string;
  line: number;
  column: number;
  suggestion?: string;
  /** Only what a setting says is lost, and not a step or a part of one. */
  setting?: true;
}

const STAGES = ['source', 'merge', 'transform', 'filter', 'validate', 'branch', 'sink'];
const STAGE = new RegExp(String.raw`^\s*(?:${STAGES.join('|')})\s+\S+\s*\{`, 'm');
/** Settings that are blocks without a name, and where they are read. */
const SETTINGS: Record<string, string[]> = {
  pipeline: ['params', 'retry'],
  source: ['auth', 'pagination'],
  merge: ['dedup'],
  sink: ['auth', 'batch', 'on_error'],
};

type Takes = [RegExp, string];
const oneOf = (...words: string[]): Takes => [
  new RegExp(String.raw`^(["']?)(?:${words.join('|')})\1$`),
  `It takes ${words.join(', ')}.`,
];
const NUMBER: Takes = [/^\d+$/, 'Write a whole number, such as 3.'];
const TIME: Takes = [/^(["']?)\d+[smhd]\1$/, 'Write it as 30s, 5m, 2h or 1d.'];
const ANY: Takes = [/./, ''];
/** What is read in each of them. In `params` every name is, with any value. */
const READS: Record<string, Record<string, Takes>> = {
  pipeline: { description: ANY, schedule: ANY, timeout: TIME, retry: ANY, params: ANY },
  retry: { max: NUMBER, backoff: oneOf('none', 'linear', 'exponential') },
  auth: {
    type: oneOf('bearer', 'oauth2', 'api_key', 'basic'),
    token: ANY,
    key: ANY,
    header: ANY,
  },
  pagination: { type: oneOf('cursor', 'offset'), param: ANY, limit: NUMBER },
  dedup: { key: ANY, window: TIME },
  batch: { size: NUMBER, parallel: NUMBER },
  on_error: { action: oneOf('log', 'retry', 'dead_letter'), continue: oneOf('true', 'false') },
};

const takes = (kind: string, key: string): Takes | undefined =>
  Object.entries(READS[kind] ?? {}).find(([name]) => name === key)?.[1];

const SPACE = /\s*/y;
const PIPELINE = /pipeline\s+(?:\w+|"[^"\n]+"|'[^'\n]+')\s*\{/y;
const BLOCK = /(\w+)(?:[ \t]+(\w+|"[^"\n]*"|'[^'\n]*'))?\s*\{/y;
const PROPERTY = /(\w+)[ \t]*:/y;
/** In `{ … }` after a colon a name may be in quotes. */
const QUOTED_PROPERTY = /["']?(\w+)["']?[ \t]*:/y;
const NEXT_PROPERTY = /\s\w+\s*:/y;
/** A mapping, and not a setting whose value has an arrow in it. */
const MAPS = /^(?!\w+[ \t]*:)[^{]*->/;
/** The statements that are no settings, and how to write them. */
const FORMS: Record<string, [(said: string) => unknown, string]> = {
  transform: [readMapping, 'Write: old.name -> new_name, with : trim() after it if it changes.'],
  validate: [(said) => /^\w+(?:\.\w+)*\s*:\s*.+$/.test(said), 'Write: name : required, string.'],
  branch: [
    (said) => /^(?:when\s+.+?|default)\s*->\s*sink\s+\w+$/.test(said),
    'Write: when price > 10 -> sink Name, or default -> sink Name.',
  ],
};
const CLOSES: Record<string, string> = { '{': '}', '[': ']', '(': ')' };

/** The source with each `//` comment blank, so that every place in it stays where it is. */
function withoutComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      let quote = '';
      for (let i = 0; i < line.length; i++) {
        if (quote) {
          if (line[i] === quote && line[i - 1] !== '\\') quote = '';
        } else if (line[i] === '"' || line[i] === "'") quote = line[i];
        else if (line.startsWith('//', i)) return line.slice(0, i).padEnd(line.length);
      }
      return line;
    })
    .join('\n');
}

/** The file opens with a pipeline that has a stage. One of passes that draw (`ocean.holo`) has none. */
export function isDataPipeline(source: string): boolean {
  const text = withoutComments(source);
  return /^\s*pipeline\b(?!\s*[:=(.])/.test(text) && STAGE.test(text);
}

/** One letter wrong, missing, extra or swapped with the next. */
function nearly(written: string, word: string): boolean {
  if (written === word || Math.abs(written.length - word.length) > 1) return false;
  let i = 0;
  while (written[i] === word[i]) i++;
  const [a, b] = [written.slice(i), word.slice(i)];
  return (
    a.slice(1) === b.slice(1) ||
    a.slice(1) === b ||
    a === b.slice(1) ||
    (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2))
  );
}

export function checkPipeline(source: string): PipelineFinding[] {
  const text = withoutComments(source);
  const found: PipelineFinding[] = [];
  const sinks = new Set([...text.matchAll(/\bsink\s+(\w+)\s*\{/g)].map((match) => match[1]));

  const say = (
    at: number,
    message: string,
    suggestion?: string,
    severity: PipelineFinding['severity'] = 'error'
  ) => {
    const before = text.slice(0, at).split('\n');
    const column = before[before.length - 1].length + 1;
    found.push({ severity, message, line: before.length, column, suggestion });
  };
  const match = (pattern: RegExp, at: number) => {
    pattern.lastIndex = at;
    return pattern.exec(text);
  };
  const skipSpace = (at: number) => at + (match(SPACE, at)?.[0].length ?? 0);
  const lineFrom = (at: number) => text.slice(at).split('\n', 1)[0].trim();

  /** Just after a text that opens at `at`, or -1 if it does not close on its line. */
  const afterText = (at: number) => {
    for (let i = at + 1; i < text.length; i++) {
      if (text[i] === text[at] && text[i - 1] !== '\\') return i + 1;
      if (text[i] === '\n' && text[at] !== '`') return -1;
    }
    return -1;
  };

  /** Just after the bracket that closes the one at `at`, or -1 with the reason said. */
  const afterBracket = (at: number): number => {
    const open: number[] = [];
    for (let i = at; i < text.length; i++) {
      const char = text[i];
      if (char === '"' || char === "'" || char === '`') {
        const after = afterText(i);
        if (after < 0) {
          say(i, 'This text is not closed', `Write ${char} where it ends.`);
          return -1;
        }
        i = after - 1;
      } else if (CLOSES[char]) open.push(i);
      else if (Object.values(CLOSES).includes(char)) {
        const last = open.pop() ?? at;
        if (CLOSES[text[last]] !== char) {
          say(i, `"${char}" does not close the "${text[last]}" before it`);
          return -1;
        }
        if (open.length === 0) return i + 1;
      }
    }
    const last = open[open.length - 1] ?? at;
    say(last, `This "${text[last]}" is not closed`, `Write "${CLOSES[text[last]]}" where it ends.`);
    return -1;
  };

  /** Where `parsePipeline` takes a block to end: it counts every bracket, those in a text too. */
  const readerEnd = (open: number) => {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}' && --depth === 0) return i + 1;
    }
    return text.length;
  };

  /**
   * A value from `at` to where `parsePipeline` ends it. -1 if it is broken. In `{ … }` after a
   * colon (`inline`) only a comma or a new line ends it.
   */
  const value = (at: number, key: string, kind: string, inline = false): number => {
    let i = at;
    while (i < text.length && text[i] !== '}') {
      const char = text[i];
      if (char === '\n') {
        if (!/(?:\|\||&&)\s*$/.test(text.slice(at, i)) && !/^\s*(?:\|\||&&)/.test(text.slice(i)))
          break;
        i = skipSpace(i);
      } else if (CLOSES[char]) i = afterBracket(i);
      else if (char === '"' || char === "'" || char === '`') {
        const after = afterText(i);
        if (after < 0) say(i, 'This text is not closed', `Write ${char} where it ends.`);
        i = after;
      } else if (inline ? char === ',' : match(NEXT_PROPERTY, i)) break;
      else i++;
      if (i < 0) return -1;
    }
    const written = text.slice(at, i).trim().replace(/,$/, '');
    const start = skipSpace(at);
    if (!written) say(at, `"${key}" has no value`, `Write it after the colon, on the same line.`);
    else if (!inline && !/\s/.test(text[at]))
      say(at, `"${key}:" needs a space before its value`, `Write ${key}: ${written}`);
    else if (SETTINGS[kind]?.includes(key))
      say(start, `"${key}" is not read: it is a block`, `Write ${key}: { … }`);
    else if (key === 'timeout' && kind !== 'params' && !TIME[0].test(written))
      say(start, `${written} is not a time`, TIME[1]);
    else {
      // A unit that touches its number is kept with it, as text.
      const [all, number] =
        /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?!x)[A-Za-z%]*/.exec(written) ?? [];
      const lost = number && lostAfter(written, all!.length, number);
      const [right, hint] = takes(kind, key) ?? ANY;
      if (lost) say(start, lost.message, lost.suggestion);
      else if (!right.test(written)) say(start, `${written} is not read as "${key}"`, hint);
    }
    return i;
  };

  /** The end of a statement that is no setting: its line, and what its brackets hold. */
  const statementEnd = (at: number): number => {
    let i = at;
    while (i >= 0 && i < text.length && text[i] !== '\n' && text[i] !== '}') {
      if (CLOSES[text[i]]) i = afterBracket(i);
      else if (text[i] === '"' || text[i] === "'") {
        const after = afterText(i);
        if (after < 0) say(i, 'This text is not closed', `Write ${text[i]} where it ends.`);
        i = after;
      } else i++;
    }
    return i;
  };

  /** A name that is not read. One of a setting is meant to be; another may be for people. */
  const unread = (at: number, word: string, known: string[], kind: string) => {
    const meant = known.find((name) => nearly(word, name));
    if (meant) say(at, `"${word}" is not read`, `Did you mean "${meant}"?`);
    else if (kind !== 'pipeline' && READS[kind])
      say(at, `"${word}" is not read in "${kind}"`, `It takes ${known.join(', ')}.`);
    else say(at, `"${word}" is not read when the pipeline runs`, undefined, 'warning');
  };

  /** The statements of a block, up to its `}`. The place after that, or -1 if it is broken. */
  const body = (open: number, kind: string, inline = false): number => {
    let at = open + 1;
    for (;;) {
      at = skipSpace(at);
      if (text[at] === ',') {
        at++;
        continue;
      }
      if (at >= text.length) {
        say(open, 'This "{" is not closed', 'Write "}" where it ends.');
        return -1;
      }
      if (text[at] === '}') return at + 1;

      if (
        kind === 'branch' ||
        kind === 'validate' ||
        (kind === 'transform' && MAPS.test(lineFrom(at)))
      ) {
        const end = statementEnd(at);
        if (end < 0) return -1;
        const said = text.slice(at, end).trim();
        const [read, hint] = FORMS[kind];
        const last = /\w+$/.exec(said)?.[0] ?? '';
        if (!read(said)) say(at, `"${said}" is not read`, hint);
        else if (kind === 'branch' && !sinks.has(last)) say(at, `There is no sink "${last}"`);
        at = end;
        continue;
      }
      const property = match(inline ? QUOTED_PROPERTY : PROPERTY, at);
      if (property) {
        const [head, key] = property;
        const first = found.length;
        const after = at + head.length;
        const known = !READS[kind] || takes(kind, key) !== undefined;
        if (!known) unread(at, key, Object.keys(READS[kind]), kind);
        if (/^\s*\|/.test(lineFrom(after))) {
          at = Math.min(endOfText(text, at, after), readerEnd(open) - 1);
          continue;
        }
        const inner = match(/[ \t]+(?=\{)/y, after);
        if (inner && SETTINGS[kind]?.includes(key)) at = body(after + inner[0].length, key, true);
        else {
          const before = found.length;
          at = value(after, key, kind, inline);
          // What is wrong with the value of a name that is not read does not matter.
          if (!known && at >= 0) found.length = before;
        }
        if (at < 0) return -1;
        for (const one of found.slice(first)) one.setting = true;
        continue;
      }
      const block = match(BLOCK, at);
      if (block) {
        at = nested(at, block, kind);
        if (at < 0) return -1;
        continue;
      }
      const line = lineFrom(at).replace(/(?!^)\s*\}$/, '');
      say(at, `"${line}" is not read`, 'Write a setting as name: value, or take it out.');
      at += Math.max(1, line.length);
    }
  };

  /** A block in a block: a stage, a setting, or something that is not read. */
  const nested = (at: number, [head, word, name]: RegExpExecArray, kind: string): number => {
    const open = at + head.length - 1;
    const stage = kind === 'pipeline' && STAGES.includes(word);
    if (stage && !/^\w+$/.test(name ?? '')) {
      const plain = (name ?? '').replace(/\W+/g, '') || 'Name';
      say(
        at,
        `This ${word} is not read: its name is one word, without quotes`,
        `Write ${word} ${plain} {`
      );
    } else if (!stage && !SETTINGS[kind]?.includes(word)) {
      const known = [...(kind === 'pipeline' ? STAGES : []), ...(SETTINGS[kind] ?? [])];
      // With a name it is meant as a step, and the program would run without it.
      if (name && !known.some((one) => nearly(word, one)))
        say(
          at,
          `"${word}" is not a step a ${kind} knows, so nothing would do it`,
          known.length ? `It takes ${known.join(', ')}.` : undefined
        );
      else unread(at, word, known, kind);
      return afterBracket(open);
    }
    const end = body(open, word);
    if (end >= 0 && readerEnd(open) !== end)
      say(open, `A "{" or "}" in a text would be counted, and this ${word} would end elsewhere`);
    return end;
  };

  const start = skipSpace(0);
  const head = match(PIPELINE, start);
  if (!head) {
    say(start, 'A pipeline needs a name and a block', 'Write: pipeline "Name" {');
    return found;
  }
  const open = start + head[0].length - 1;
  const end = body(open, 'pipeline');
  if (end < 0) return found;
  const rest = skipSpace(end);
  if (rest < text.length)
    say(
      rest,
      `"${lineFrom(rest)}" is outside the pipeline, and is not read`,
      'Put it in a file of its own.'
    );

  // On a line that has one already, this check says what to write.
  const said = new Set(found.filter((one) => one.severity === 'error').map((one) => one.line));
  for (const { message, line = text.slice(0, open).split('\n').length } of parsePipeline(source)
    .errors)
    if (!said.has(line)) found.push({ severity: 'error', message, line, column: 1 });
  return found.sort((a, b) => a.line - b.line || a.column - b.column);
}
