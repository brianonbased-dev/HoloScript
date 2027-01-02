/**
 * Objects made `using` a template, with what the template gives them written in: its settings, traits,
 * handlers and parts. Every target is given the scene like this, so none has to know of templates.
 *
 * What an object says itself wins, setting by setting: a new colour leaves the roughness alone.
 * So it is with a part: one named again inside the object is that part changed, not one more.
 * The scene that is given is not changed, and one that uses no template comes back as it is.
 */
import type { AmountNote, HoloDomainBlock, HoloObjectDecl, HoloTemplate, HoloValue } from '../parser/HoloCompositionTypes';
import { bothAskFirst } from './SceneAskFirst';
import { handlersWithTemplate } from './SceneReactions';

type Block = Record<string, unknown>;

/** Templates can use templates, so a short text could ask for more things than there is room for. */
export const MOST_FILLED = 20_000;

/** An amount is one value: a range over `5 g ± 1` must not keep that middle. */
function isBlock(value: unknown): value is Block {
  return !!value && (value as Block).type !== 'Amount' && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).some((key) => key.startsWith('__'));
}

/** `own` over `base`. Another kind of thing, a sphere where there was a box, takes nothing over. */
function over(base: unknown, own: unknown): unknown {
  if (own === undefined) return base;
  if (!isBlock(base) || !isBlock(own) || (own.type && base.type && own.type !== base.type)) return own;
  return { ...base, ...Object.fromEntries(Object.entries(own).map(([key, value]) => [key, over(base[key], value)])) };
}

type Noted = { amounts?: Record<string, AmountNote> };
/** What was written for the amounts of `own` over `base`: of `base`, only for what `own` leaves unsaid. */
function notes(base: Noted | undefined, own: Noted, said: unknown): Noted {
  const kept = Object.entries(base?.amounts ?? {}).filter(([key]) => !Object.keys((said ?? {}) as Block).includes(key));
  return kept.length ? { amounts: { ...Object.fromEntries(kept), ...own.amounts } } : {};
}

/** A change to a part, without what it leaves unsaid. No parts means none of its own, or those there would be made over themselves. */
const saying = (change: HoloObjectDecl) => ({ children: undefined, ...Object.fromEntries(Object.entries(change).filter(([key, value]) => value !== undefined && (key !== 'directives' || (value as unknown[]).length))) });

/**
 * Every object made with a template that is not here, told so, so that no target draws a box in its
 * place. Only objects are looked into: a scene can hold much more than those.
 */
function nameMissing<T>(node: T, known: ReadonlyMap<string, unknown>): T {
  let now = node as Block;
  for (const key of ['objects', 'spatialGroups', 'groups', 'children']) {
    const inside = now[key];
    if (!Array.isArray(inside)) continue;
    const told = inside.map((one) => (one && typeof one === 'object' ? nameMissing(one, known) : one));
    if (told.some((one, i) => one !== inside[i])) now = { ...now, [key]: told };
  }
  const { template } = now;
  if (typeof template === 'string' && Array.isArray(now.properties) && !known.has(template)) now = { ...now, notMadeFrom: template };
  return now as T;
}

export function fillTemplates<T>(composition: T): T {
  const { templates, children, domainBlocks } = (composition ?? {}) as {
    templates?: HoloTemplate[];
    children?: HoloTemplate[];
    domainBlocks?: HoloDomainBlock[];
  };
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const known = new Map<string, HoloTemplate>();
  for (const one of [...list(templates), ...list(children).filter(({ type }) => type === 'template')]) if (one.name) known.set(one.name, one);
  if (!known.size) return nameMissing(composition, known);
  const materials = new Map(list(domainBlocks).filter(({ keyword }) => keyword === 'material').map(({ name, properties }) => [name, properties]));
  let filled = 0;

  /** `obj` over what it is made from: a template, or the part of the same name. */
  const onto = (obj: HoloObjectDecl, template: HoloTemplate | HoloObjectDecl, made: HoloObjectDecl[]): HoloObjectDecl => {
    // Every `cut` is one more hole: those of the template stay beside its own.
    const once = (all: unknown) => list(all).filter(({ key }) => key !== 'cut');
    const said = new Set(once(obj.properties).map(({ key }) => key));
    const given = new Map(once(template.properties).map(({ key, value }) => [key, value]));
    const lines = list(template.properties).find(({ key }) => key === 'amounts');
    const settle = (key: string, own: unknown) => {
      const base = given.get(key);
      if (key === 'ask_first') return bothAskFirst(base, own) as HoloValue; // it only ever adds
      const named = key === 'material' && typeof base === 'string' && isBlock(own);
      return over(named ? (materials.get(base) ?? { preset: base }) : base, own) as HoloValue;
    };
    const traits = new Map(list(obj.traits).map((trait) => [trait.name, trait]));
    const from = new Map(list(template.traits).map((trait) => [trait.name, trait]));
    const own: HoloObjectDecl[] = list(obj.children);
    const parts = [
      ...made.map((part) => own.filter(({ name }) => name === part.name).reduce((now, change) => onto({ ...now, ...saying(change) }, now, list(now.children)), part)),
      ...own.filter(({ name }) => !made.some((part) => part.name === name)),
    ];
    // An animation of its own takes the place of the template's of the same name.
    const mine = list(obj.directives);
    const animations = list(template.directives).filter(({ type, name }) => type === 'animation' && !mine.some((one) => one.type === type && one.name === name));
    const keptHandlers = handlersWithTemplate(obj.keptHandlers, template.keptHandlers);
    const remembered = list(template.state?.properties).filter(({ key }) => !list(obj.state?.properties).some((one) => one.key === key));
    return {
      ...obj,
      // Its own come last: of two that say the same in other words, the later is followed.
      properties: [
        ...list(template.properties).filter(({ key }) => !said.has(key)),
        ...list(obj.properties).map((one) => (given.has(one.key) ? { ...one, value: settle(one.key, one.value), ...(one.key === 'amounts' && notes(lines, one, one.value)) } : one)),
      ],
      traits: [
        ...list(template.traits).filter(({ name }) => !traits.has(name)),
        ...list(obj.traits).map((trait) => (from.has(trait.name) ? { ...trait, config: over(from.get(trait.name).config, trait.config), ...notes(from.get(trait.name), trait, trait.config) } : trait)),
      ],
      ...(animations.length && { directives: [...animations, ...mine] }),
      ...(parts.length && { children: parts }),
      ...(remembered.length && { state: { type: 'State' as const, properties: [...remembered, ...list(obj.state?.properties)] } }),
      ...(keptHandlers && { keptHandlers: [...keptHandlers] }),
    };
  };

  /** `inside` is the templates this is a part of: one that holds itself stops there. */
  const walk = (value: unknown, inside: string[]): unknown => {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      const all = value.map((one) => walk(one, inside));
      return all.some((one, i) => one !== value[i]) ? all : value;
    }
    let node = value as Block;
    if (inside.length && node.type === 'Object') filled++;
    for (const [key, one] of Object.entries(node)) {
      if (key === 'templates' || key === 'loc') continue;
      const now = walk(one, inside);
      if (now !== one) node = { ...node, [key]: now };
    }
    const template = typeof node.template === 'string' && Array.isArray(node.properties) ? known.get(node.template) : undefined;
    if (!template || inside.includes(template.name) || filled >= MOST_FILLED) return node;
    // Copies: some targets take one part met twice for the same part.
    return onto(node as unknown as HoloObjectDecl, template, walk(structuredClone(list(template.children)), [...inside, template.name]) as HoloObjectDecl[]);
  };
  const whole = walk(composition, []) as T;
  if (whole === composition) return nameMissing(composition, known);
  // Its parts now stand where it is used, and nowhere else.
  return { ...nameMissing(whole, known), templates: list(templates).map(({ children: _parts, ...one }) => one) };
}
