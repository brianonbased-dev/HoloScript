/**
 * HS1020, the check of `ask_first` (docs/proposals/ask-first.md): each kind of change it names must be one
 * there is. A mistyped kind would otherwise promise a question that nobody meant, or miss the one they did.
 * Every message is for somebody who does not read code.
 */
import { ASK_FIRST_KINDS, readAskFirst } from '../compiler/SceneAskFirst';

export const ASK_FIRST_CODE = 'HS1020';
export interface AskFirstFinding {
  message: string;
  hint: string;
  loc?: { line: number; column: number };
}

const HINT = `Use any of ${ASK_FIRST_KINDS.map((kind) => `"${kind}"`).join(', ')}, or "any" for every change.`;

interface Said {
  type?: string;
  name?: unknown;
  key?: unknown;
  value?: unknown;
  properties?: unknown;
  loc?: { start?: { line: number; column: number } };
}

export function checkAskFirst(ast: unknown): AskFirstFinding[] {
  const found: AskFirstFinding[] = [];
  const look = (who: string, said: unknown, loc?: AskFirstFinding['loc']) => {
    for (const word of readAskFirst(said).unknown) {
      const what = typeof word === 'string' ? `"${word}"` : JSON.stringify(word) ?? 'nothing';
      found.push({ message: `${who} asks first about ${what}, and there is no such kind of change.`, hint: HINT, loc });
    }
  };
  const seen = new Set<unknown>();
  const walk = (one: unknown): void => {
    if (!one || typeof one !== 'object' || seen.has(one)) return;
    seen.add(one);
    if (Array.isArray(one)) return one.forEach(walk);
    const { type, name, properties, loc } = one as Said;
    if (type === 'State') return; // a scene may remember something by any name
    const who = typeof name === 'string' && name ? `"${name}"` : 'A thing with no name';
    if (Array.isArray(properties)) {
      for (const said of properties as Said[]) if (said?.key === 'ask_first') look(who, said.value, said.loc?.start ?? loc?.start);
    } else if (properties && typeof properties === 'object' && 'ask_first' in properties) {
      look(who, (properties as { ask_first: unknown }).ask_first, loc?.start);
    }
    Object.entries(one).forEach(([key, value]) => key !== 'loc' && walk(value));
  };
  const scene = ast as { askFirst?: unknown; askFirstAt?: { loc: AskFirstFinding['loc'] } } | null | undefined;
  if (scene?.askFirst !== undefined) look('The scene', scene.askFirst, scene.askFirstAt?.loc);
  walk(ast);
  return found;
}
