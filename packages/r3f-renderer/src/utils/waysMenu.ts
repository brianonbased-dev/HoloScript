/**
 * The Ways square: every Way of the world, and only those (docs/proposals/ways.md). Pressed, it
 * opens a ring of them. A Way is stepped into with one more press, or dragged onto a thing or a
 * spot; `Pick a place` and then a press on the scene does the same without dragging. A closed one is
 * there too, with why. Beside it, while they are anybody else, is the way back to themselves.
 *
 * They are page buttons, like the other controls (controlsOverlay.ts), and act when let go of.
 */
import type { Camera, Object3D } from 'three';
import type { SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { Being, readable, type Thing } from './being';
import { nameOf, type PadKind } from './bindings';
import type { Insets } from './controlShapes';
import { iconOf } from './icons';
import { Lighting } from './lighting';
import type { Hands } from './walkAround';

/** The most Ways in the ring. With more there is one tile for all of them. */
export const MOST = 4;
/** Tiles, how wide the words under one may be, and how far they are from the middle for each number of them. */
export const TILE = 56;
const WORDS = 72;
const TALLEST = TILE + 36;
const RADIUS = [0, 0, 84, 105, 116, 112];
/** A window smaller than this gets a list. */
const ROOM = { width: 312, height: 316 };
/** How long a finger rests on a thing to ask what Ways fit it, in seconds, and how far it may wander. */
const RESTS = 0.5;
const STEADY = 10;
/** How far from a small thing a finger still touches it, in pixels. */
const FINGER = 32;
const EDGE = 16;

const DARK = 'rgba(24,24,27,.9)';
export const WAYS_CSS = `
[data-ways-square],[data-ways-home]{position:absolute;box-sizing:border-box;top:calc(${EDGE}px + var(--top));height:${TILE}px;border:2px solid #fff!important;border-radius:12px;background:${DARK};z-index:3}
[data-ways-square]{left:calc(${EDGE}px + var(--left));width:${TILE}px;display:flex;flex-direction:column;align-items:center;justify-content:center}
[data-ways-square] kbd,[data-ways-home] kbd,[data-way] kbd{font-family:inherit;font-size:14px;font-weight:600;line-height:18px;color:#fde68a}
[data-ways-square] b,[data-ways-home] b{font-weight:600;line-height:18px;white-space:nowrap}
[data-ways-home]{left:calc(${EDGE + TILE + 8}px + var(--left));padding:0 12px!important;display:flex;align-items:center;gap:8px}
[data-ways-home].alone{left:calc(${EDGE}px + var(--left))}
[data-ways-veil]{position:absolute;inset:0;background:rgba(9,9,11,.55);pointer-events:auto;touch-action:none;z-index:2}
[data-ways-ring],[data-ways-sheet]{z-index:3}
[data-ways-ring]{position:absolute;inset:0;pointer-events:none}
[data-scene-controls] [data-way]{position:absolute;width:${WORDS}px;display:flex;flex-direction:column;align-items:center;gap:0;border:0;background:none;text-align:center}
[data-way] span{position:relative;box-sizing:border-box;width:${TILE}px;height:${TILE}px;display:grid;place-items:center;border:2px solid #fff;border-radius:12px;background:${DARK}}
[data-way] b{font-weight:600;line-height:18px;max-height:36px;max-width:${WORDS}px;overflow:hidden;background:${DARK};border-radius:4px;box-sizing:border-box;padding:0 4px;overflow-wrap:anywhere}
[data-way] i{position:absolute;right:-6px;top:-6px;width:20px;height:20px;border-radius:50%;background:#fff;color:#18181b;display:grid;place-items:center}
[data-ways-square] kbd,[data-way] kbd{position:absolute;left:-8px;top:-8px;min-width:22px;box-sizing:border-box;padding:0 4px;border:1px solid #fff;border-radius:6px;background:#18181b;text-align:center}
[data-way][aria-current] span{outline:3px solid #fff;outline-offset:-8px}
[data-way][aria-disabled] span,[data-way][aria-disabled] b{color:#a1a1aa;border-color:#a1a1aa}
[data-way][aria-pressed=true] span{background:#fff;color:#18181b}
[data-ways-sheet]{position:absolute;inset:calc(80px + var(--top)) calc(${EDGE}px + var(--right)) calc(${EDGE}px + var(--bottom)) calc(${EDGE}px + var(--left));max-width:420px;margin:0 auto;overflow:auto;pointer-events:auto;background:#18181b;border:2px solid #fff;border-radius:12px;padding:8px;display:flex;flex-direction:column;gap:8px;box-sizing:border-box}
[data-scene-controls] [data-ways-sheet] [data-way]{position:relative;width:100%;flex:none;flex-direction:row;gap:12px;text-align:left;touch-action:pan-y}
[data-ways-sheet] [data-way] b{max-width:none;background:none}
[data-ways-sheet] [data-way] small{font-size:14px;color:#d4d4d8}
[data-ways-said]{position:absolute;top:calc(${EDGE}px + var(--top));left:calc(80px + var(--left));right:calc(72px + var(--right));min-height:${TILE}px;display:flex;align-items:center;justify-content:center;text-align:center;z-index:4;font-size:16px}
[data-ways-said]>div{background:${DARK};border-radius:8px;padding:8px 12px}
[data-ways-places]{position:absolute;top:calc(88px + var(--top));left:calc(${EDGE}px + var(--left));right:calc(${EDGE}px + var(--right));display:flex;flex-wrap:wrap;gap:8px;justify-content:center;z-index:3}
[data-scene-controls] [data-place]{min-height:48px;padding:0 16px;border:2px solid #fff;border-radius:24px;background:${DARK};display:flex;align-items:center;gap:8px}
[data-ways-ghost]{position:absolute;width:${TILE}px;height:${TILE}px;margin:-${TILE + 12}px 0 0 -${TILE / 2}px;display:grid;place-items:center;border-radius:12px;background:#fff;color:#18181b;z-index:5}
[data-ways-dragging] [data-ways-ring],[data-ways-dragging] [data-ways-sheet]{opacity:0}
[data-ways-dragging] [data-ways-veil]{background:none}
[data-ways-back] [data-said],[data-ways-many] [data-said]{left:calc(80px + var(--left))}
[data-ways-back] [data-said]{top:calc(${EDGE + TILE + 8}px + var(--top));left:calc(${EDGE}px + var(--left));right:calc(${EDGE}px + var(--right))}
[data-ways-open] [data-said]{display:none}
`;

type Open = 'ring' | 'sheet' | 'place' | null;
/** What the marks on things are called now. */
export interface MenuNow {
  hand: Hands['hand'];
  pad: PadKind;
  insets: Insets;
}

const make = (tag: string, data: Record<string, string>, ...inside: (Node | string)[]) => {
  const element = document.createElement(tag);
  Object.assign(element.dataset, data);
  element.append(...inside);
  if (tag === 'button') (element as HTMLButtonElement).type = 'button';
  return element;
};

export class WaysMenu {
  open: Open = null;
  /** Something was pressed, so it is drawn again at once. */
  stale = true;
  /** The Way whose place is being chosen. */
  placing: SceneWay | null = null;
  readonly lighting: Lighting;
  /** Steps in only once a place has been picked. */
  private where = false;
  /** Only the Ways that fit this. */
  private only: Thing | null = null;
  private said = '';
  private shown = '';
  private hold: ReturnType<typeof setTimeout> | null = null;
  private dragging: { way: SceneWay; ghost: HTMLElement } | null = null;
  private letGo = false;
  private byKeys = false;
  private readonly made: HTMLElement[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly canvas: HTMLElement,
    readonly being: Being,
    private readonly camera: () => Camera,
    scene: Object3D
  ) {
    this.lighting = new Lighting(scene);
    addEventListener('keydown', this.onKey, true);
    document.addEventListener('pointerlockchange', this.onLock);
    for (const [type, act] of this.rests) canvas.addEventListener(type, act as EventListener);
  }

  remove(): void {
    this.close();
    this.draw({ hand: 'keys', pad: 'xbox', insets: { top: 0, right: 0, bottom: 0, left: 0 } }, true);
    this.lighting.remove();
    removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('pointerlockchange', this.onLock);
    for (const [type, act] of this.rests) this.canvas.removeEventListener(type, act as EventListener);
  }

  private get hands(): Hands {
    return this.being.hands;
  }
  /** Is there anything to choose? */
  get many(): boolean {
    return this.being.ways.length > 1;
  }

  /** Before every picture: what a key or a gamepad can ask for now, and the lights where the things are. */
  follow(camera: Camera): void {
    const { away, next } = this.being;
    this.hands.more = [...(this.many ? ['ways'] : []), ...(away ? ['home'] : []), ...(next ? ['view'] : [])];
    this.lighting.follow(camera);
  }

  /** Something asked for by a key or a gamepad. Says whether it was for this. */
  ask(what: string): boolean {
    if (what === 'ways') this.toggle(true);
    else if (what === 'home') this.home();
    else if (what === 'view') {
      this.being.nextView();
      this.did('view');
    } else if (what === 'stop' && (this.open || this.being.away)) this.back();
    else if (what === 'menu:ok') (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-way],[data-place]')?.click();
    else if (what === 'menu:no') this.back();
    else if (/^menu:-?1$/.test(what)) this.go(Number(what.slice(5)));
    else return false;
    return true;
  }
  private did(what: string): void {
    this.hands.done.set(what, (this.hands.done.get(what) ?? 0) + 1);
  }
  home(): void {
    this.close();
    if (this.being.away) this.did('home');
    this.being.home();
  }
  /** One step back: out of a list, or else out of a body. */
  private back(): void {
    if (this.open) this.close();
    else this.home();
  }

  toggle(byKeys = false): void {
    if (this.open) return this.close();
    if (!this.many) return;
    this.did('ways');
    this.show(byKeys);
  }
  private show(byKeys: boolean, only: Thing | null = null): void {
    this.stale = true;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    this.only = only;
    this.where = false;
    this.said = only ? `Ways to be the ${readable(only.name)}` : '';
    this.byKeys = byKeys;
    this.open = width < ROOM.width || height < ROOM.height ? 'sheet' : 'ring';
    this.hands.menu = 'covers';
    if (document.pointerLockElement === this.canvas) {
      this.letGo = true;
      document.exitPointerLock();
    }
  }
  close(): void {
    this.stale = true;
    const inside = this.root.contains(document.activeElement);
    this.open = this.placing = this.only = null;
    this.said = '';
    this.where = this.byKeys = false;
    this.hands.menu = null;
    this.hands.pick = null;
    this.lighting.clear();
    this.endDrag();
    if (inside) this.canvas.focus({ preventScroll: true });
  }

  /** A Way was pressed. */
  private choose(way: SceneWay): void {
    this.stale = true;
    const { being } = this;
    const shut = being.shut(way);
    if (shut) {
      this.said = shut.why;
      return;
    }
    if (this.only) return this.enter(way, { thing: this.only });
    // Where there are several things to be, they say which.
    if (this.where || (Being.needsThing(way) && being.fits(way).length > 1)) return this.place(way);
    this.enter(way, {});
  }
  private enter(way: SceneWay, to: Parameters<Being['enter']>[1]): void {
    const went = this.being.enter(way, to);
    if (went) this.close();
    else this.said = this.being.shut(way)?.why ?? 'That did not work here';
  }

  /** The first of two taps is done: now where. */
  private place(way: SceneWay): void {
    this.stale = true;
    const byKeys = this.byKeys;
    this.close();
    this.byKeys = byKeys;
    this.open = 'place';
    this.placing = way;
    this.hands.menu = 'beside';
    this.hands.pick = (x, y) => this.drop(way, x, y);
    this.lighting.show(this.being.fits(way));
    this.said = this.askFor(way);
  }
  private askFor(way: SceneWay): string {
    const on = this.hands.hand === 'touch' ? 'Tap' : 'Click';
    return Being.needsThing(way) ? `${on} a lit thing` : way.body ? `${on} the ground where you want to stand` : `${on} a lit thing, or a spot to look from`;
  }

  private under(way: SceneWay | null, x: number, y: number) {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    return this.being.under(way, (x / width) * 2 - 1, 1 - (y / height) * 2, this.camera(), { x: (FINGER * 2) / width, y: (FINGER * 2) / height });
  }
  /** Where a drag ends and where the second tap goes: the same place gives the same thing. */
  drop(way: SceneWay, x: number, y: number): void {
    this.stale = true;
    const to = this.under(way, x, y);
    if (to.thing || (to.spot && !Being.needsThing(way))) return this.enter(way, to);
    // Missed. They are not sent back to the beginning.
    if (this.open !== 'place') this.place(way);
    this.said = this.askFor(way);
  }

  private startDrag(way: SceneWay): void {
    this.stale = true;
    const ghost = make('div', { waysGhost: '' }, iconOf(way.icon, 32));
    this.root.append(ghost);
    this.root.toggleAttribute('data-ways-dragging', true);
    this.dragging = { way, ghost };
    this.lighting.show(this.being.fits(way));
    this.said = Being.needsThing(way) ? 'Drop it on a lit thing' : way.body ? 'Drop it where you want to stand' : 'Drop it on a lit thing, or on a spot to look from';
  }
  private moveDrag(x: number, y: number): void {
    if (!this.dragging) return;
    Object.assign(this.dragging.ghost.style, { left: `${x}px`, top: `${y}px` });
    const { way } = this.dragging;
    this.lighting.spot(Being.needsThing(way) ? null : this.under(way, x, y).spot ?? null);
  }
  private endDrag(): void {
    this.dragging?.ghost.remove();
    this.dragging = null;
    this.root.toggleAttribute('data-ways-dragging', false);
  }

  private readonly onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (event.ctrlKey || event.metaKey || event.altKey || target?.closest?.('input,textarea,select,[contenteditable]')) return;
    const key = event.key.toLowerCase();
    const { bindings } = this.hands;
    const digit = /^[1-9]$/.test(key) ? Number(key) : 0;
    const on = { arrowright: 1, arrowdown: 1, arrowleft: -1, arrowup: -1 }[key];
    if (key === 'escape' || bindings.stop.keys.includes(key)) {
      if (!this.open && !this.being.away) return;
      this.back();
    } else if (!this.open) return;
    else if (bindings.ways.keys.includes(key)) this.close();
    else if (digit) (this.buttons[digit - 1] as HTMLElement | undefined)?.click();
    else if (on && this.open !== 'place') this.go(on);
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  /** The browser lets go of the mouse on Esc and says nothing of the key, which was meant for this as well. */
  private readonly onLock = () => {
    if (document.pointerLockElement) return;
    const mine = this.letGo;
    this.letGo = false;
    if (!mine && document.hasFocus() && this.being.away) this.back();
  };

  private get buttons(): HTMLElement[] {
    return Array.from(this.root.querySelectorAll<HTMLElement>('[data-way],[data-place]'));
  }
  private go(by: number): void {
    const { buttons } = this;
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    buttons[(at + by + buttons.length) % buttons.length]?.focus({ preventScroll: false });
  }

  /** A finger resting on a thing asks which Ways fit it. */
  private readonly rests: [string, (event: PointerEvent) => void][] = (() => {
    let from: [number, number] = [0, 0];
    const end = () => {
      if (this.hold) clearTimeout(this.hold);
      this.hold = null;
    };
    return [
      ['pointerdown', (event) => {
        end();
        if (event.button !== 0 || this.open || !this.many || document.pointerLockElement === this.canvas) return;
        const { left, top } = this.canvas.getBoundingClientRect();
        from = [event.clientX, event.clientY];
        this.hold = setTimeout(() => {
          const { thing } = this.under(null, from[0] - left, from[1] - top);
          if (!thing) return;
          navigator.vibrate?.(10);
          this.show(false, thing);
          // The click that ends it is not one on the thing.
          this.hands.pick = () => undefined;
        }, RESTS * 1000);
      }],
      ['pointermove', (event) => {
        if (Math.hypot(event.clientX - from[0], event.clientY - from[1]) > STEADY) end();
      }],
      ['pointerup', end],
      ['pointercancel', end],
      ['contextmenu', (event) => event.preventDefault()],
    ];
  })();

  /** Every so often: what there is. Nothing is touched unless something changed. */
  draw({ hand, pad, insets }: MenuNow, gone = false): void {
    this.stale = false;
    const { being, open, many } = this;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const { bindings } = this.hands;
    const list = being.ways.filter((way) => !this.only || being.suits(way, this.only));
    const state = list.map((way) => ({ way, shut: being.shut(way), here: way.name === being.way.name }));
    const places = this.placing ? being.fits(this.placing) : [];
    const now = JSON.stringify([gone, hand, pad, insets, width, height, open, many, being.away, being.way.name, state.map(({ way, shut, here }) => [way.name, way.icon, shut, here]), places.map(({ name }) => name), this.where, this.said, nameOf(bindings, 'ways', 'keys'), nameOf(bindings, 'home', 'keys')]);
    if (now === this.shown) return;
    this.shown = now;
    const focused = (document.activeElement as HTMLElement | null)?.dataset;
    const held = focused?.way ?? focused?.place;
    // What is being dragged has the finger, so it stays on the page.
    if (this.dragging && !gone) {
      this.say();
      return;
    }
    for (const one of this.made.splice(0)) one.remove();
    this.root.toggleAttribute('data-ways-many', many && !gone);
    this.root.toggleAttribute('data-ways-back', being.away && !gone);
    this.root.toggleAttribute('data-ways-open', !!open && !gone);
    if (gone) return;
    const add = <T extends HTMLElement>(element: T): T => {
      this.made.push(element);
      this.root.append(element);
      return element;
    };
    const keyFor = (action: string) => (hand === 'touch' ? [] : [make('kbd', {}, nameOf(bindings, action, hand, pad))]);
    const word = (text: string) => make('b', {}, text);

    if (many) {
      const square = add(make('button', { waysSquare: '' }, iconOf('ways', 24)));
      const line = make('div', {}, word(hand === 'touch' ? 'Ways' : ''), ...keyFor('ways'));
      if (hand !== 'touch') line.replaceChildren(word('Ways'), ' ', ...keyFor('ways'));
      square.append(line);
      square.setAttribute('aria-label', `Ways. You are in ${being.way.name}`);
      square.setAttribute('aria-expanded', String(!!open));
      this.press(square, () => this.toggle());
    }
    if (being.away) {
      const home = add(make('button', { waysHome: '' }, iconOf('home', 24), word('Back'), ...keyFor('home')));
      home.setAttribute('aria-label', 'Back to yourself');
      home.classList.toggle('alone', !many);
      this.press(home, () => this.home());
    }
    if (open === 'ring' || open === 'sheet') {
      const veil = make('div', { waysVeil: '' });
      add(veil).addEventListener('click', () => this.close());
      this.list(open, state, hand);
    }
    if (open === 'place' && this.placing) {
      const way = this.placing;
      const bar = add(make('div', { waysPlaces: '' }));
      const names = places.map(({ name }) => readable(name) || name);
      const choices = places.slice(0, 6).map((thing, i): [string, () => void] => [names.filter((one) => one === names[i]).length > 1 ? `${names[i]} ${names.slice(0, i + 1).filter((one) => one === names[i]).length}` : names[i], () => this.enter(way, { thing })]);
      if (!Being.needsThing(way)) choices.push(['Straight ahead', () => this.drop(way, width / 2, height * 0.62)]);
      choices.push(['Never mind', () => this.close()]);
      choices.forEach(([text, act], i) => {
        const button = make('button', { place: text }, ...(hand === 'keys' && i < 9 ? [make('kbd', {}, String(i + 1))] : []), text);
        this.press(button, act);
        bar.append(button);
      });
    }
    this.say();
    const wanted = this.byKeys && open ? (this.buttons.find(({ dataset }) => (dataset.way ?? dataset.place) === held) ?? this.buttons.find((one) => one.hasAttribute('aria-current')) ?? this.buttons[0]) : null;
    wanted?.focus({ preventScroll: true });
  }

  private say(): void {
    const line = this.root.querySelector<HTMLElement>('[data-ways-said]') ?? make('div', { waysSaid: '' });
    if (!line.isConnected) {
      line.setAttribute('role', 'status');
      this.root.append(line);
    }
    line.replaceChildren(...(this.said ? [make('div', {}, this.said)] : []));
    line.hidden = !this.said;
    line.style.display = this.said ? '' : 'none';
  }

  private list(open: 'ring' | 'sheet', all: { way: SceneWay; shut: { why: string; locked: boolean } | null; here: boolean }[], hand: Hands['hand']): void {
    const ring = open === 'ring';
    const holder = make('div', ring ? { waysRing: '' } : { waysSheet: '' });
    holder.setAttribute('role', 'group');
    holder.setAttribute('aria-label', 'Ways');
    this.made.push(holder);
    this.root.append(holder);
    const tile = (id: string, icon: string, label: string, badge?: string) => {
      const n = holder.childElementCount + 1;
      const face = make('span', {}, iconOf(icon, 28), ...(hand === 'keys' && n < 10 ? [make('kbd', {}, String(n))] : []));
      if (badge) face.append(make('i', {}, iconOf(badge, 16)));
      const button = make('button', { way: id }, face, make('b', {}, label));
      button.setAttribute('aria-label', label);
      holder.append(button);
      return button;
    };
    const some = ring && all.length > MOST ? all.slice(0, MOST) : all;
    for (const { way, shut, here } of some) {
      const button = tile(way.name, way.icon, way.name, shut?.locked ? 'lock' : here ? 'check' : undefined);
      if (here) button.setAttribute('aria-current', 'true');
      if (shut) {
        button.setAttribute('aria-disabled', 'true');
        button.setAttribute('aria-label', `${way.name}, ${shut.locked ? 'locked' : 'not here'}: ${shut.why}`);
        if (!ring) button.append(make('small', {}, shut.why));
      }
      this.press(button, () => this.choose(way), shut ? undefined : way);
    }
    if (some.length < all.length) {
      this.press(tile('…', 'more', 'More'), () => {
        this.open = 'sheet';
        this.stale = true;
      });
    }
    const around = Array.from(holder.children) as HTMLElement[];
    if (!this.only) {
      const pick = tile('⌖', 'spot', 'Pick a place');
      pick.setAttribute('aria-pressed', String(this.where));
      this.press(pick, () => {
        this.where = !this.where;
        this.stale = true;
        this.said = this.where ? 'Now pick a Way' : '';
      });
      if (ring) this.at(pick, 0, 0);
    }
    if (!ring) return;
    const count = around.length;
    const start = count === 2 ? 180 : count === 4 ? -135 : -90;
    around.forEach((button, i) => {
      const to = ((start + (i * 360) / count) * Math.PI) / 180;
      this.at(button, Math.cos(to) * RADIUS[count], Math.sin(to) * RADIUS[count]);
    });
  }
  private at(button: HTMLElement, x: number, y: number): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    Object.assign(button.style, { left: `${width / 2 + x - WORDS / 2}px`, top: `${height / 2 - (TALLEST - TILE) / 2 + y - TILE / 2}px` });
  }

  /** Menus act when they are let go of. A Way that was pulled away from its place is being dragged. */
  private press(button: HTMLElement, act: () => void, drags?: SceneWay): void {
    let from: [number, number] | null = null;
    let dragged = false;
    const place = (event: PointerEvent): [number, number] => {
      const { left, top } = this.canvas.getBoundingClientRect();
      return [event.clientX - left, event.clientY - top];
    };
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault(); // the scene keeps the keyboard
      event.stopPropagation();
      this.hands.idle = 0;
      if (event.pointerType === 'touch') this.hands.hand = 'touch';
      if (event.button !== 0) return;
      from = place(event);
      dragged = false;
      if (drags) button.setPointerCapture?.(event.pointerId);
    });
    button.addEventListener('pointermove', (event) => {
      if (!from || !drags) return;
      const at = place(event);
      if (!dragged && Math.hypot(at[0] - from[0], at[1] - from[1]) > STEADY) {
        dragged = true;
        this.startDrag(drags);
      }
      if (dragged) this.moveDrag(...at);
    });
    button.addEventListener('pointerup', (event) => {
      if (dragged && drags) {
        const at = place(event);
        this.close();
        this.drop(drags, ...at);
      }
      from = null;
    });
    button.addEventListener('pointercancel', () => {
      if (dragged) this.close();
      from = null;
    });
    button.addEventListener('click', () => {
      if (dragged) dragged = false;
      else act();
    });
  }
}
