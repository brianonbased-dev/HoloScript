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
import type { HoloAction, HoloStatement } from '../parser/HoloCompositionTypes';
import { FOLLOWS, IN_TRAITS, type SceneBehavior, type SceneStateValue } from './SceneState';

/** The `.hs` reader (@holoscript/wasm/node), handed in so that core does not load it. */
export interface HsReader {
  parse(text: string): string;
  validate_detailed(text: string): string;
  compile_to_uaal(text: string): string;
}
export type JoinedScene = { holo: string; behavior: SceneBehavior } | { wrong: string; file: string; line: number };

const NAMED = /^\/\/ *(?:\.\/)?([\w-]+\.(?:hsplus|hs))\b/gm;
const FROM_PLUS = /import\s*\{[^{}]*\}\s*from\s*["'][^"'\n]*\.hsplus["']/g;
/** The sums an action can do itself (engine's DeterministicHsplusActionRuntime.ts). */
const SUMS = new Map([['min', 2], ['max', 2], ['floor', 1], ['abs', 1], ['sqrt', 1], ['sin', 1], ['cos', 1], ['acos', 1]]);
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
  const at = plain.search(new RegExp(`\\b${word.replace(/\W/g, '\\$&')}\\b`));
  return plain.slice(0, Math.max(at, 0)).split('\n').length;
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
    const takes = new Map([...SUMS, ...Object.entries(behavior.rules).map(([name, rule]) => [name, rule.takes] as const)]);

    const said = saidIn(ast.logic);
    for (const word of said.words) known(word, plus.name, plus.text, state, 'state');
    /** An action calling another does what that one does. */
    const whole = (body: HoloStatement[], depth = 0): HoloStatement[] =>
      body.flatMap((line) => {
        const at = (line as { loc?: Loc }).loc?.start.line ?? 0;
        if (line.type === 'IfStatement') return [{ ...line, consequent: whole(line.consequent, depth), alternate: line.alternate && whole(line.alternate, depth) }];
        if (line.type === 'Assignment') return [line];
        const call = line.type === 'ExpressionStatement' && line.expression.type === 'CallExpression' ? line.expression : null;
        if (!call || call.callee.type !== 'Identifier' || call.arguments.length) throw new Wrong(plus.name, at, 'an action can set the state, ask "if", and do another action');
        known(call.callee.name, plus.name, plus.text, actions, 'action');
        if (depth > 8) throw new Wrong(plus.name, at, `"${call.callee.name}" goes round in circles`);
        return whole(actions.get(call.callee.name)!.body, depth + 1);
      });
    const rule = (_key: string, v: any) => {
      if (_key === 'loc') return undefined;
      return v?.type === 'CallExpression' && v.callee.name in behavior.rules ? { ...v, callee: { type: 'MemberExpression', object: { type: 'Identifier', name: 'rules' }, property: v.callee.name, computed: false } } : v;
    };
    const done = parseHolo('composition "" { logic { action a() { return { allowed: true, outcome: "done" } } } }').ast!.logic!.actions[0].body;
    for (const action of actions.values()) {
      const body = whole(action.body);
      for (const { name, gives } of saidIn(body).calls) {
        known(name, plus.name, plus.text, takes, 'rule');
        if (takes.get(name) !== gives) throw new Wrong(plus.name, lineOf(plus.text, `${name}(`), `"${name}" takes ${takes.get(name)}, and is given ${gives}`);
      }
      behavior.actions.push(JSON.parse(JSON.stringify({ ...action, body: [...body, ...done] }, rule)) as HoloAction);
    }

    for (const { imported } of from[0].specifiers) known(imported, 'the scene', holo, actions, 'action');
    const usable = new Set(from[0].specifiers.map(({ imported }) => imported));
    const traits = new Map<unknown, string>(); // the settings in a trait's { }, and whose they are
    JSON.stringify(scene.ast, function (this: { key?: string; type?: string }, key, v) {
      if (key === 'keptHandlers') for (const { name } of saidIn(v).calls) known(name, 'the scene', holo, usable, 'action');
      if (v?.__bind) for (const word of saidIn(v).words) known(word, 'the scene', holo, state, 'state');
      if (v?.config) traits.set(v.config, v.name);
      const trait = traits.get(this);
      if (v?.__bind && !(trait ? IN_TRAITS[trait] === key : FOLLOWS.includes(key === 'value' ? this.key! : key)))
        throw new Wrong('the scene', lineOf(holo, String(v.source)), `only ${[...FOLLOWS, ...Object.entries(IN_TRAITS).map(([name, word]) => `${word} in @${name}`)].join(', ')} can follow the state`);
      if (this?.type === 'StateProperty' && key === 'key') known(v, 'the scene', holo, state, 'state');
      return v;
    });
    return { holo: holo.replace(FROM_PLUS, (all) => all.replace(/[^\n]/g, ' ')), behavior };
  } catch (error) {
    if (error instanceof Wrong) return { wrong: error.message, file: error.file, line: error.line };
    throw error;
  }
}
