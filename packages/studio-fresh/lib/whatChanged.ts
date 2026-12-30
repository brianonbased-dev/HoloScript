/**
 * whatChanged: what is different between the scene now and a helper's idea, in plain words.
 *
 * Worked out from the two scenes' data, never from what the helper says about them, so an idea
 * that also takes something away cannot keep quiet about it. Everything the 3D window is given
 * counts: place, look, movement, clicks, lights, the camera and the sky.
 */
type Node = { type?: unknown; id?: unknown; children?: unknown };

const MAX_NAMES = 12;
const MAX_NAME = 40;

/** One line of plain text: no line breaks, no hidden or direction-changing characters. */
export function plainLine(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  const line = text.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  const letters = Array.from(line);
  return letters.length > max ? `${letters.slice(0, max - 1).join('').trimEnd()}…` : line;
}

/** What a part with no name of its own is called. */
function nameless(type: string): string {
  if (/light/i.test(type)) return 'the light';
  if (/camera/i.test(type)) return 'where you look from';
  if (/environment|sky|fog|background/i.test(type)) return 'the sky and air';
  return '';
}

type Part = { said: string; own: string; named: boolean };

function partsOf(scene: unknown): Map<string, Part> {
  const parts = new Map<string, Part>();
  const visit = (node: Node, key: string, said: string, named: boolean) => {
    const { children, ...own } = node;
    parts.set(key, { said, own: JSON.stringify(own), named });
    const seen = new Map<string, number>();
    for (const child of Array.isArray(children) ? (children as Node[]) : []) {
      if (typeof child !== 'object' || child === null) continue;
      const type = typeof child.type === 'string' ? child.type : '';
      const name = plainLine(child.id, MAX_NAME);
      // The whole name tells two things apart, even where only its start is shown.
      const label = typeof child.id === 'string' && child.id ? `"${child.id}` : type;
      const nth = (seen.get(label) ?? 0) + 1;
      seen.set(label, nth);
      visit(child, `${key}/${label}#${nth}`, name ? `“${name}”` : nameless(type) || said, Boolean(name || nameless(type)));
    }
  };
  if (typeof scene === 'object' && scene !== null) visit(scene as Node, '', 'the scene as a whole', false);
  return parts;
}

function list(label: string, names: Set<string>): string {
  if (!names.size) return '';
  const all = [...names];
  const more = all.length - MAX_NAMES;
  return `${label}: ${all.slice(0, MAX_NAMES).join(', ')}${more > 0 ? ` and ${more} more` : ''}.`;
}

/** The sentence under an idea. `before` is the scene now, `after` the scene with the idea. */
export function whatChanged(before: { code: string; scene: unknown }, after: { code: string; scene: unknown }): string {
  const [was, is] = [partsOf(before.scene), partsOf(after.scene)];
  const added = new Set<string>();
  const changed = new Set<string>();
  const removed = new Set<string>();
  for (const [key, part] of is) {
    const old = was.get(key);
    if (!old) (part.named ? added : changed).add(part.said);
    else if (old.own !== part.own) changed.add(part.said);
  }
  for (const [key, part] of was) if (!is.has(key)) (part.named ? removed : changed).add(part.said);
  const lines = [list('Added', added), list('Changed', changed), list('Removed', removed)].filter(Boolean);
  if (lines.length) return `${lines.join(' ')} Nothing else you can see changes.`;
  return before.code.trim() === after.code.trim()
    ? 'Nothing changes.'
    : "Nothing you can see changes. Only words the 3D view doesn't show are different.";
}
