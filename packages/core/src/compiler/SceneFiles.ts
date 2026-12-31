/**
 * SceneFiles: joins a scene to the files that say how it behaves and how it decides
 * (docs/FORMATS.md: `.holo` composes, `.hsplus` behaves, `.hs` decides).
 *
 *   import { feed } from "./starter.hsplus"        in the scene
 *   @import { stage } from "./feed.hs"             in starter.hsplus
 *
 * The files stand one after another in one text, each under a line with its name (`// feed.hs`).
 * Each is read by its own reader. Every name one file uses of another, or of the state, must be
 * there: one that is not refuses the whole, with its file and line, because a rule that is guessed
 * at gives a wrong answer that looks right. Nothing is run or fetched here.
 */
import { parseHolo } from '../parser/HoloCompositionParser';
import { HoloScriptPlusParser } from '../parser/HoloScriptPlusParser';
import type { HoloAction, HoloComposition, HoloStatement } from '../parser/HoloCompositionTypes';
import { copyWith, numberIn, textWith } from './SceneCopies';
import { FOLLOWS, IN_TRAITS, rehearsed, type SceneBehavior, type SceneStateValue, type SceneWatch } from './SceneState';

/** The `.hs` reader (@holoscript/wasm/node), handed in so that core does not load it. */
export interface HsReader {
  parse(text: string): string;
  validate_detailed(text: string): string;
  compile_to_uaal(text: string): string;
}
export type JoinedScene =
  | {
      holo: string;
      behavior: SceneBehavior;
      /**
       * The whole text with one number of the scene changed: what a `mend` the visitor said yes to
       * does. Only the scene is written to, never the files that say how it behaves or what right
       * means. Null when the number cannot be found or changed.
       */
      mended(part: string, property: string, value: number): string | null;
    }
  | { wrong: string; file: string; line: number };

const NAMED = /^\/\/ *(?:\.\/)?([\w-]+\.(?:hsplus|hs))\b/gm;
const FROM_PLUS = /import\s*\{[^{}]*\}\s*from\s*["'][^"'\n]*\.hsplus["']/g;
/** The sums an action can do itself (engine's DeterministicHsplusActionRuntime.ts). */
const SUMS = new Map([['min', 2], ['max', 2], ['floor', 1], ['abs', 1], ['sqrt', 1], ['sin', 1], ['cos', 1], ['acos', 1]]);
/** What an action can ask of its own scene, and how much each is told. */
const OWN = new Map([['rehearse', 4], ['mend', 3]]);
/** The most changed copies of a scene that are got ready. */
const MOST_COPIES = 20;
/** How the machine keeps what a rule was given: each rule begins by doing so. */
const KEEP = 0xcb;

class Wrong extends Error {
  constructor(readonly file: string, readonly line: number, message: string) {
    super(message);
  }
}
type Loc = { start: { line: number } } | undefined;
interface Said {
  calls: { name: string; gives: number }[];
  words: string[];
}

/** What an action or a rule calls, and the words of the state it reads or sets. */
function saidIn(tree: unknown): Said {
  const said: Said = { calls: [], words: [] };
  JSON.stringify(tree, (_key, v) => {
    if (v?.type === 'CallExpression') {
      const { name, property } = v.callee;
      said.calls.push({ name: name ?? String(property?.name ?? property), gives: v.arguments.length });
    }
    if (v?.type === 'MemberExpression' && v.object?.name === 'state') said.words.push(v.property);
    if (v?.type === 'Assignment' && String(v.target).startsWith('state.')) said.words.push(v.target.split('.')[1]);
    if (typeof v?.source === 'string' && v.__bind) said.words.push(v.source.replace(/^state\./, ''));
    return v;
  });
  return said;
}

/** The line a word first stands on, notes and quoted text aside. */
function lineOf(text: string, word: string): number {
  const plain = text.replace(/\/\/.*|\/\*[\s\S]*?\*\/|"[^"\n]*"/g, (all) => all.replace(/[^\n]/g, ' '));
  const at = plain.search(new RegExp(`\\b${word.replace(/\W/g, '\\$&')}${/\w$/.test(word) ? '\\b' : ''}`));
  return plain.slice(0, Math.max(at, 0)).split('\n').length;
}

/**
 * What the scene's `sim_contract { invariant "name" { … } }` says must stay so, and what its
 * `on_wrong(failed) { noticed(failed) }` does when one stops being so. Null when there is no
 * `on_wrong` and nothing is rehearsed: with nobody to tell, nothing is watched.
 */
function readWatch(scene: HoloComposition, holo: string, rehearses: boolean, action: (name: string) => HoloAction): SceneWatch | null {
  const [handler, second] = (scene.eventHandlers ?? []).filter(({ event }) => event === 'on_wrong');
  if (!handler) return rehearses ? { must: readMust(scene, holo) } : null;
  const wrong = (word: string, message: string) => new Wrong('the scene', lineOf(holo, word), message);
  if (second) throw new Wrong('the scene', second.loc?.start.line ?? 0, 'a scene has one on_wrong');
  const [only, more] = handler.body;
  const call = only?.type === 'ExpressionStatement' && only.expression.type === 'CallExpression' && !more ? only.expression : null;
  const told = handler.parameters.map(({ name }) => name);
  const given = call?.arguments.map((one) => (one.type === 'Identifier' ? one.name : '')) ?? [];
  if (call?.callee.type !== 'Identifier' || told.length > 1 || given.some((name) => name !== told[0]))
    throw wrong('on_wrong', 'on_wrong does one action, and can tell it what failed: on_wrong(failed) { noticed(failed) }');
  const { name: does, parameters } = action(call.callee.name);
  if (parameters.length !== given.length) throw wrong('on_wrong', `"${does}" is told ${parameters.length ? 'something' : 'nothing'}, and on_wrong tells it ${given.length ? 'what failed' : 'nothing'}`);
  const must = readMust(scene, holo);
  if (!must.length) throw wrong('on_wrong', 'on_wrong needs something that must stay true: sim_contract { invariant "name" { … } }');
  return { must, does, ...(given.length ? { told: parameters[0].name } : {}) };
}

/** Each `invariant`, and the question that says whether it holds. */
function readMust(scene: HoloComposition, holo: string): SceneWatch['must'] {
  const names = new Set<string>();
  return (scene.contract?.invariants ?? []).map(({ name, expr }, i) => {
    const at = holo.slice(0, Math.max(holo.indexOf(`"${name}"`), 0)).split('\n').length;
    if (names.has(name)) throw new Wrong('the scene', at, `two things that must stay true are called "${name}"`);
    names.add(name);
    const { ast, errors } = parseHolo(`composition "" { logic { action must${i}() { state.holds = ${expr} } } }`);
    const [ask] = ast?.logic?.actions ?? [];
    let odd = errors.length > 0 || !expr || ask?.body.length !== 1 || ask.body[0].type !== 'Assignment';
    JSON.stringify(ask?.body, (key, v) => {
      if (v?.type === 'Identifier' && key !== 'callee' && v.name !== 'state') odd = true;
      return v;
    });
    if (odd) throw new Wrong('the scene', at, `"${name}" must be yes or no, from the state, numbers and rules: struck_right(state.blows)`);
    return { name, ask };
  });
}

export function joinScene(text: string, hs: HsReader): JoinedScene | null {
  const names = [...text.matchAll(NAMED)];
  if (!names.length || !FROM_PLUS.test(text.slice(0, names[0].index))) return null;
  FROM_PLUS.lastIndex = 0;
  const files = new Map(names.map((m, i) => [m[1], text.slice(m.index, names[i + 1]?.index)]));
  const holo = text.slice(0, names[0].index);
  const file = (from: string, asks: string, asking: string) => {
    const name = from.replace(/^.*\//, '');
    const found = files.get(name);
    if (found === undefined) throw new Wrong(asks, asking.slice(0, asking.indexOf(from)).split('\n').length, `${name} is not here`);
    return { name, text: found };
  };
  const known = (name: string, at: string, asking: string, among: { has(name: string): boolean }, what: string) => {
    if (!among.has(name)) throw new Wrong(at, lineOf(asking, name), `there is no ${what} called "${name}"`);
  };

  /** A `.hs` file as steps, and where each of its rules begins. */
  const readRules = ({ name, text: code }: { name: string; text: string }) => {
    const [mistake] = JSON.parse(hs.validate_detailed(code)).errors;
    if (mistake) throw new Wrong(name, mistake.line, mistake.message);
    const tree = JSON.parse(hs.parse(code));
    const rules = new Map<string, { takes: number; at: number }>();
    for (const { declaration: one } of tree.body) if (one?.type === 'Function') rules.set(one.name, { takes: one.params.length, at: -1 });
    for (const { name: called } of saidIn(tree).calls) known(called, name, code, rules, 'rule');
    const { error, instructions: steps } = JSON.parse(hs.compile_to_uaal(code));
    if (error) throw new Wrong(name, 0, error);
    for (const [rule, about] of rules) {
      about.at = steps.findIndex((s: { opCode: number; operands?: unknown[] }) => s.opCode === KEEP && String(s.operands?.[0]).startsWith(`__hs::${rule}::`));
      if (about.at < 0) throw new Wrong(name, lineOf(code, rule), `the rule "${rule}" is given nothing to go by`);
    }
    return { steps, rules };
  };

  try {
    const scene = parseHolo(holo);
    if (!scene.success || !scene.ast) return null; // the scene's own reader names the mistake
    const from = (scene.ast.imports ?? []).filter(({ source }) => source.endsWith('.hsplus'));
    if (from.length > 1) throw new Wrong('the scene', from[1].loc?.start.line ?? 0, 'a scene follows one .hsplus file');
    const plus = file(from[0].source, 'the scene', holo);
    const [bad] = new HoloScriptPlusParser().parse(plus.text).errors;
    if (bad) throw new Wrong(plus.name, bad.line, bad.message);
    // The scene reader knows the same line without its @.
    const { ast, errors } = parseHolo(plus.text.replace(/@import\b/g, ' import'));
    if (errors.length || !ast) throw new Wrong(plus.name, errors[0]?.loc?.line ?? 0, errors[0]?.message ?? 'it cannot be read');

    const state = new Map((ast.state?.properties ?? []).map(({ key, value }) => [key, value as SceneStateValue]));
    const actions = new Map((ast.logic?.actions ?? []).map((action) => [action.name, action]));
    const behavior: SceneBehavior = { state: Object.fromEntries(state), actions: [], steps: [], rules: {} };
    for (const { source, specifiers } of ast.imports ?? []) {
      const { steps, rules } = readRules(file(source, plus.name, plus.text));
      for (const { imported } of specifiers) {
        known(imported, plus.name, plus.text, rules, 'rule');
        behavior.rules[imported] = { file: behavior.steps.length, ...rules.get(imported)! };
      }
      behavior.steps.push(steps);
    }
    for (const word of OWN.keys()) if (word in behavior.rules) throw new Wrong(plus.name, lineOf(plus.text, word), `"${word}" is a word of the language, so a rule needs another name`);
    const takes = new Map([...SUMS, ...OWN, ...Object.entries(behavior.rules).map(([name, rule]) => [name, rule.takes] as const)]);

    const said = saidIn(ast.logic);
    for (const word of said.words) known(word, plus.name, plus.text, state, 'state');
    /** An action calling another does what that one does. */
    const whole = (body: HoloStatement[], depth = 0): HoloStatement[] =>
      body.flatMap((line) => {
        const at = (line as { loc?: Loc }).loc?.start.line ?? 0;
        if (line.type === 'IfStatement') return [{ ...line, consequent: whole(line.consequent, depth), alternate: line.alternate && whole(line.alternate, depth) }];
        if (line.type === 'Assignment') return [line];
        const call = line.type === 'ExpressionStatement' && line.expression.type === 'CallExpression' ? line.expression : null;
        if (call?.callee.type === 'Identifier' && call.callee.name === 'mend') return [{ type: 'IfStatement', condition: call, consequent: [] } as HoloStatement]; // asked, and nothing more
        if (!call || call.callee.type !== 'Identifier' || call.arguments.length) throw new Wrong(plus.name, at, 'an action can set the state, ask "if", and do another action');
        known(call.callee.name, plus.name, plus.text, actions, 'action');
        if (actions.get(call.callee.name)!.parameters.length) throw new Wrong(plus.name, at, `"${call.callee.name}" has to be told something, which only on_wrong can do`);
        if (depth > 8) throw new Wrong(plus.name, at, `"${call.callee.name}" goes round in circles`);
        return whole(actions.get(call.callee.name)!.body, depth + 1);
      });
    const rule = (_key: string, v: any) => {
      if (_key === 'loc') return undefined;
      return v?.type === 'CallExpression' && (OWN.has(v.callee.name) || v.callee.name in behavior.rules) ? { ...v, callee: { type: 'MemberExpression', object: { type: 'Identifier', name: 'rules' }, property: v.callee.name, computed: false } } : v;
    };
    /** The changes the scene rehearses. Each is written out in full, so that its copy is got ready here and nothing else can be tried. */
    const changes = new Map<string, [part: string, property: string, value: number]>();
    const noteChanges = (body: HoloStatement[], at: string, asking: string) =>
      JSON.stringify(body, (_key, v) => {
        if (v?.type !== 'CallExpression' || !OWN.has(v.callee.name)) return v;
        const word: string = v.callee.name;
        const wrong = (message: string) => new Wrong(at, lineOf(asking, word), message);
        if (at === 'the scene') throw wrong(`what must stay true cannot ${word}`);
        const [part, property, size] = v.arguments;
        const value = size.type === 'UnaryExpression' && size.operator === '-' ? -size.argument.value : size.value;
        if (typeof part.value !== 'string' || typeof property.value !== 'string' || typeof value !== 'number' || !Number.isFinite(value))
          throw wrong(`${word} needs a part, one of its settings and a number, written out: ${word}("Wheel", "teeth", 20${word === 'mend' ? '' : ', 60'})`);
        if (!numberIn(holo, part.value, property.value)) throw wrong(`${word} needs one part called "${part.value}" with a number for "${property.value}"`);
        if (word === 'rehearse') changes.set(rehearsed(part.value, property.value, value), [part.value, property.value, value]);
        if (changes.size > MOST_COPIES) throw wrong(`a scene can rehearse ${MOST_COPIES} changes`);
        return v;
      });
    const done = parseHolo('composition "" { logic { action a() { return { allowed: true, outcome: "done" } } } }').ast!.logic!.actions[0].body;
    const ready = (action: HoloAction, at: string, asking: string): HoloAction => {
      const body = whole(action.body);
      for (const { name, gives } of saidIn(body).calls) {
        known(name, at, asking, takes, 'rule');
        if (takes.get(name) !== gives) throw new Wrong(at, lineOf(asking, `${name}(`), `"${name}" takes ${takes.get(name)}, and is given ${gives}`);
      }
      noteChanges(body, at, asking);
      return JSON.parse(JSON.stringify({ ...action, body: [...body, ...done] }, rule)) as HoloAction;
    };
    for (const action of actions.values()) behavior.actions.push(ready(action, plus.name, plus.text));

    for (const { imported } of from[0].specifiers) known(imported, 'the scene', holo, actions, 'action');
    const usable = new Set(from[0].specifiers.map(({ imported }) => imported));
    const watch = readWatch(scene.ast, holo, changes.size > 0, (name) => {
      known(name, 'the scene', holo, usable, 'action');
      return actions.get(name)!;
    });
    if (changes.size && !watch?.must.length) throw new Wrong(plus.name, lineOf(plus.text, 'rehearse'), 'rehearse needs something that must stay true: sim_contract { invariant "name" { … } }');
    if (watch) {
      for (const { ask } of watch.must) for (const word of saidIn(ask).words) if (word !== 'holds') known(word, 'the scene', holo, state, 'state');
      behavior.watch = { ...watch, must: watch.must.map(({ name, ask }) => ({ name, ask: ready(ask, 'the scene', holo) })) };
    }
    const traits = new Map<unknown, string>(); // the settings in a trait's { }, and whose they are
    JSON.stringify(scene.ast, function (this: { key?: string; type?: string }, key, v) {
      if (key === 'keptHandlers') for (const { name, gives } of saidIn(v).calls) {
          known(name, 'the scene', holo, usable, 'action');
          if (!gives && actions.get(name)!.parameters.length) throw new Wrong('the scene', lineOf(holo, name), `"${name}" has to be told something, which only on_wrong can do`);
        }
      if (v?.__bind) for (const word of saidIn(v).words) known(word, 'the scene', holo, state, 'state');
      if (v?.config) traits.set(v.config, v.name);
      const trait = traits.get(this);
      if (v?.__bind && !(trait ? IN_TRAITS[trait] === key : FOLLOWS.includes(key === 'value' ? this.key! : key)))
        throw new Wrong('the scene', lineOf(holo, String(v.source)), `only ${[...FOLLOWS, ...Object.entries(IN_TRAITS).map(([name, word]) => `${word} in @${name}`)].join(', ')} can follow the state`);
      if (this?.type === 'StateProperty' && key === 'key') known(v, 'the scene', holo, state, 'state');
      return v;
    });
    const plain = holo.replace(FROM_PLUS, (all) => all.replace(/[^\n]/g, ' '));
    if (changes.size) behavior.copies = Object.fromEntries([...changes].map(([key, change]) => [key, copyWith(plain, behavior, ...change)]));
    const mended = (part: string, property: string, value: number) => {
      const scene = textWith(holo, part, property, value);
      return scene === null ? null : scene + text.slice(holo.length);
    };
    return { holo: plain, behavior, mended };
  } catch (error) {
    if (error instanceof Wrong) return { wrong: error.message, file: error.file, line: error.line };
    throw error;
  }
}
