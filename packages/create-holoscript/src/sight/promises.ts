/**
 * What a person should see, read from the scene itself.
 *
 * A sight check does not take a hand-written list of expectations. It reads the
 * checked scene (the `scene` that templates/_starter-three/starter/check.js
 * returns) and turns its traits and click handlers into promises about the
 * picture. Anything the scene asks for that sight cannot check yet is listed in
 * `unchecked`, so the receipt says what it did not look at.
 */

export type Vec3 = [number, number, number];

export interface SceneObject {
  name: string;
  props: Record<string, unknown>;
  traits: Record<string, Record<string, unknown>>;
  line?: number;
}

export interface SceneHandler {
  param: string | null;
  body: unknown[];
}

export interface CheckedScene {
  name: string;
  objects: SceneObject[];
  handlers: Record<string, SceneHandler>;
}

interface Base {
  id: string;
  /** The object the promise is about (for click promises, the one clicked). */
  object: string;
  line?: number;
  /** One plain sentence: what a person should see. */
  says: string;
}

/** The colour the object should show: its glow colour when it glows, otherwise its colour. */
interface Coloured {
  color: string;
}

export type SightPromise =
  | (Base & Coloured & { kind: 'lands' })
  | (Base & Coloured & { kind: 'seen' })
  | (Base & Coloured & { kind: 'glows' })
  | (Base & { kind: 'click-toggles'; target: string; trait: 'glowing' })
  | (Base & Coloured & { kind: 'click-spawns'; spawns: string; at: Vec3 });

export interface DerivedPromises {
  promises: SightPromise[];
  /** What the scene asks for that sight does not check yet, in plain words. */
  unchecked: string[];
}

/** The renderer's colour for an object that names none (main.js). */
export const DEFAULT_COLOR = '#cccccc';

const at = (line?: number) => (line ? ` (line ${line})` : '');

function isDrawable(o: SceneObject): boolean {
  return o.props.type === undefined && typeof o.props.geometry === 'string';
}

function appearance(o: SceneObject): string {
  const base = typeof o.props.color === 'string' ? o.props.color : DEFAULT_COLOR;
  const glow = o.traits.glowing;
  if (glow) return typeof glow.color === 'string' ? glow.color : base;
  return base;
}

export function derivePromises(scene: CheckedScene): DerivedPromises {
  const promises: SightPromise[] = [];
  const unchecked: string[] = [];
  const byName = new Map(scene.objects.map((o) => [o.name, o]));

  for (const o of scene.objects) {
    if (!isDrawable(o)) continue;
    const color = appearance(o);
    const where = at(o.line);
    if ('physics' in o.traits && 'collidable' in o.traits) {
      promises.push({
        id: `lands:${o.name}`,
        kind: 'lands',
        object: o.name,
        line: o.line,
        color,
        says: `${o.name} falls, comes to rest, and can be seen where it rests${where}.`,
      });
    } else {
      promises.push({
        id: `seen:${o.name}`,
        kind: 'seen',
        object: o.name,
        line: o.line,
        color,
        says: `${o.name} can be seen where the scene puts it, in its colour${where}.`,
      });
    }
    if ('glowing' in o.traits) {
      promises.push({
        id: `glows:${o.name}`,
        kind: 'glows',
        object: o.name,
        line: o.line,
        color,
        says: `${o.name} visibly glows${where}.`,
      });
    }
    if ('grabbable' in o.traits) {
      unchecked.push(`${o.name}: grabbing and throwing are not checked by sight yet.`);
    }
    if ('hoverable' in o.traits) {
      unchecked.push(`${o.name}: the hover highlight is not checked by sight yet.`);
    }
  }

  for (const [event, handler] of Object.entries(scene.handlers ?? {})) {
    if (event !== 'on_click') {
      unchecked.push(`${event} handler: not checked by sight yet.`);
      continue;
    }
    for (const stmt of handler.body) {
      readClickStatement(stmt, handler.param, byName, promises, unchecked);
    }
  }
  return { promises, unchecked };
}

type Node = Record<string, unknown> & { type?: string };

function isTargetOf(node: unknown, param: string | null): boolean {
  const n = node as Node | undefined;
  return (
    !!n &&
    n.type === 'MemberExpression' &&
    (n.object as Node | undefined)?.type === 'Identifier' &&
    (n.object as Node).name === param &&
    n.property === 'target'
  );
}

function literal(node: unknown): unknown {
  const n = node as Node | undefined;
  return n && n.type === 'Literal' ? n.value : undefined;
}

function numberOf(node: unknown): number | undefined {
  const n = node as Node | undefined;
  if (!n) return undefined;
  if (n.type === 'Literal' && typeof n.value === 'number') return n.value;
  if (n.type === 'UnaryExpression') {
    const inner = numberOf(n.argument);
    return inner === undefined ? undefined : -inner;
  }
  return undefined;
}

function readClickStatement(
  stmt: unknown,
  param: string | null,
  byName: Map<string, SceneObject>,
  promises: SightPromise[],
  unchecked: string[]
): void {
  const s = stmt as Node;
  const cond = s.condition as Node | undefined;
  const clicked =
    s.type === 'IfStatement' && cond?.type === 'BinaryExpression' && cond.operator === '=='
      ? isTargetOf(cond.left, param)
        ? literal(cond.right)
        : isTargetOf(cond.right, param)
          ? literal(cond.left)
          : undefined
      : undefined;
  if (typeof clicked !== 'string' || s.alternate) {
    unchecked.push(
      'on_click: a statement other than `if (event.target == "Name") { ... }` is not checked by sight yet.'
    );
    return;
  }
  const line = byName.get(clicked)?.line;
  for (const inner of (s.consequent as unknown[]) ?? []) {
    const call = (inner as Node).expression as Node | undefined;
    const name = (call?.callee as Node | undefined)?.name;
    const args = (call?.arguments as unknown[]) ?? [];
    if ((inner as Node).type !== 'ExpressionStatement' || call?.type !== 'CallExpression') {
      unchecked.push(
        `on_click for ${clicked}: a statement that is not a call is not checked by sight yet.`
      );
      continue;
    }
    if (name === 'toggle_trait' && literal(args[1]) === 'glowing') {
      const target = isTargetOf(args[0], param) ? clicked : literal(args[0]);
      if (typeof target !== 'string') {
        unchecked.push(
          `on_click for ${clicked}: toggle_trait with an unknown target is not checked.`
        );
        continue;
      }
      promises.push({
        id: `click-toggles:${clicked}:${target}`,
        kind: 'click-toggles',
        object: clicked,
        target,
        trait: 'glowing',
        line,
        says: `Clicking ${clicked} switches ${target === clicked ? 'its' : `${target}'s`} glow off at once, and clicking again switches it back on${at(line)}.`,
      });
      continue;
    }
    if (name === 'spawn') {
      const spawns = literal(args[0]);
      const pos = ((args[1] as Node | undefined)?.elements as unknown[] | undefined)?.map(numberOf);
      const original = typeof spawns === 'string' ? byName.get(spawns) : undefined;
      if (!original || !pos || pos.length !== 3 || pos.some((v) => v === undefined)) {
        unchecked.push(
          `on_click for ${clicked}: a spawn the checker could not read is not checked.`
        );
        continue;
      }
      promises.push({
        id: `click-spawns:${clicked}:${original.name}`,
        kind: 'click-spawns',
        object: clicked,
        spawns: original.name,
        at: pos as Vec3,
        color: appearance(original),
        line,
        says: `Clicking ${clicked} adds a new ${original.name} that can be seen${at(line)}.`,
      });
      continue;
    }
    unchecked.push(`on_click for ${clicked}: ${String(name)}(…) is not checked by sight yet.`);
  }
}
