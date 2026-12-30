/**
 * keepWorkspace: the visitor's workspace, kept between visits in their own browser and nowhere
 * else. Nothing here can send anything. Browsers can refuse to keep things, or be full, so each
 * step says whether it worked and none of them throws.
 *
 * The scene's data is kept beside its text, because only the server can read the text.
 *
 * A scene that breaks the page would break it again on every visit. So openings are counted, and
 * the count is cleared once the page has settled: after two that never settled, it is left alone.
 */
export type Workspace = { code: string; scene: unknown; note: string };
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

export const KEPT_KEY = 'studio-fresh.workspace';
export const OPENING_KEY = 'studio-fresh.opening';
const MAX_TRIES = 2;

/** Scene data is an object (never a list, text or nothing). */
export function isSceneData(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** This browser's own storage, or null where it is refused. */
export function browserStore(): Store {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function attempt<T>(step: () => T, otherwise: T): T {
  try {
    return step();
  } catch {
    return otherwise;
  }
}

export function keep(store: Store, { code, scene, note }: Workspace): boolean {
  if (!store) return false;
  return attempt(() => {
    store.setItem(KEPT_KEY, JSON.stringify({ v: 1, code, scene, note }));
    store.removeItem(OPENING_KEY);
    return true;
  }, false);
}

/** What is kept, without counting it as an opening. */
export function peekKept(store: Store): Workspace | null {
  return attempt(() => {
    const { v, code, scene, note } = JSON.parse(store?.getItem(KEPT_KEY) || '{}') ?? {};
    const whole = v === 1 && typeof code === 'string' && code.trim() && isSceneData(scene) && typeof note === 'string';
    return whole ? { code, scene, note } : null;
  }, null);
}

export function openKept(store: Store): { found: 'none' | 'broken' } | { found: 'kept'; workspace: Workspace } {
  const workspace = peekKept(store);
  if (!workspace) return { found: 'none' };
  const tries = attempt(() => Number(store!.getItem(OPENING_KEY)) || 0, 0);
  if (tries >= MAX_TRIES) return { found: 'broken' };
  attempt(() => store!.setItem(OPENING_KEY, String(tries + 1)), undefined);
  return { found: 'kept', workspace };
}

/** The page with the kept workspace on it is up and fine. */
export function settled(store: Store): void {
  attempt(() => store?.removeItem(OPENING_KEY), undefined);
}

export function forgetKept(store: Store): void {
  attempt(() => store?.removeItem(KEPT_KEY), undefined);
  attempt(() => store?.removeItem(OPENING_KEY), undefined);
}
