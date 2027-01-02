/**
 * `ask_first` (docs/proposals/ask-first.md): which changes to a thing get a question before anything is
 * changed. Here is the one answer to "does this change need a question first?", for whoever makes the
 * change: Studio, the house AI, an agent, a tool, a running program.
 *
 *   composition "Kitchen" {
 *     ask_first: ["remove"]                        every thing in the scene
 *     object "Vase" { ask_first: "any" }           this one asks about every change
 *     object "Jug" { ask_first: ["size"] }         and this one about its size as well
 *   }
 *
 * The word can only add questions. What holds a thing (the scene, a group, the thing it is a part of,
 * the template it is made from) adds to what the thing says itself, and nothing takes one away. When in
 * doubt it asks: a kind nobody named gets a question, and so does every change to a thing whose
 * `ask_first` cannot be read.
 *
 * Nothing is sent anywhere and no AI decides. This file reads no other, so any program can carry it.
 */

/** What a change to a thing can be, in the order they are written in. Anything else is asked about. */
export const ASK_FIRST_KINDS = ['look', 'size', 'place', 'contents', 'remove'] as const;
export type AskFirstKind = (typeof ASK_FIRST_KINDS)[number];

/** These get a question whether or not the scene says so: something might be lost. */
const ALWAYS: readonly string[] = ['contents', 'remove'];
const isKind = (word: unknown): word is AskFirstKind => ASK_FIRST_KINDS.includes(word as AskFirstKind);

/** What one `ask_first` says: the kinds it adds, and what is in it that is no kind. */
export function readAskFirst(said: unknown): { kinds: AskFirstKind[]; unknown: unknown[] } {
  const words = Array.isArray(said) ? said : [said];
  const unknown = words.filter((word) => word !== 'any' && !isKind(word));
  const every = words.includes('any') || unknown.length > 0;
  return { kinds: ASK_FIRST_KINDS.filter((kind) => every || words.includes(kind)), unknown };
}

/** Two `ask_first` about the same thing, as one that says what both say. */
export function bothAskFirst(one: unknown, other: unknown): unknown {
  return one === undefined ? other : other === undefined ? one : [one, other].flat();
}

/** Every kind of change that gets a question, for a thing that all of `said` holds for. */
export function kindsThatAsk(...said: unknown[]): AskFirstKind[] {
  const added = said.filter((one) => one !== undefined).flatMap((one) => readAskFirst(one).kinds);
  return ASK_FIRST_KINDS.filter((kind) => ALWAYS.includes(kind) || added.includes(kind));
}

/** Does a change of this kind need a question first? `asks` is the thing's own list: none when the scene never says the word. */
export function needsAsking(kind: string, asks: readonly string[] = ALWAYS): boolean {
  return !isKind(kind) || ALWAYS.includes(kind) || asks.includes(kind);
}

interface Node {
  id?: string;
  props: Record<string, unknown>;
  children?: Node[];
  askFirst?: AskFirstKind[];
  askFirstSaid?: AskFirstKind[];
}

/**
 * Gives every named thing its full list, when the scene says the word anywhere. A scene that never says
 * it is left as it is. The scene and each thing that says the word keep what they said beside that
 * (`askFirstSaid`), so that a line taken out can be told even where it only names what is always asked. The word comes out of the settings, which are what a thing is drawn from.
 */
export function settleAskFirst(root: Node, scene?: unknown): void {
  const says = (node: Node): boolean => node.props?.ask_first !== undefined || !!node.children?.some(says);
  if (scene === undefined && !says(root)) return;
  const walk = (node: Node, around: unknown[]) => {
    const own = node.props?.ask_first;
    const said = bothAskFirst(node === root ? scene : undefined, own);
    if (said !== undefined) node.askFirstSaid = readAskFirst(said).kinds;
    const all = own === undefined ? around : [...around, own];
    if (own !== undefined) delete node.props.ask_first;
    if (own !== undefined || (node !== root && node.id)) node.askFirst = kindsThatAsk(...all);
    for (const child of node.children ?? []) walk(child, all);
  };
  walk(root, [scene]);
}
