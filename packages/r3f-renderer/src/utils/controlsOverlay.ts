/**
 * The controls on the page, over the scene: a stick, buttons, keycaps, one hint at a time and a
 * list of everything. They are ordinary page buttons, not drawn in the scene, so that a keyboard, a
 * switch and a screen reader reach them as well.
 *
 * It decides nothing: SceneControls says what is there, and controlShapes.ts where.
 */
import { SIZE, placesFor, type Box, type Insets } from './controlShapes';
import { iconOf } from './icons';
import { WAYS_CSS } from './waysMenu';
import type { Hand, Hands } from './walkAround';
import { REACH } from './walkAround';

export interface ShownControl {
  id: string;
  label: string;
  icon: string;
  part: string;
  /** Its key or button. Empty for a finger. */
  key: string;
  /** Are its words still needed? A keycap whose words are not goes away whole. */
  words: boolean;
  /** Said to those who cannot see it. */
  aria: string;
  /** Not there now: nothing is in reach to use it on. */
  away?: boolean;
}
export interface Shown {
  hand: Hand;
  name: string | null;
  controls: ShownControl[];
  hint: { id: string; icon: string; text: string } | null;
  help: { id: string; icon: string; label: string; how: string }[] | null;
  /** Shapes drawn in the scene instead of icons (SceneShapes). */
  shapes: boolean;
  aim: boolean;
  /** Words with no control: something here answers. */
  aside: string | null;
}
/** Where a shape goes, in place of an icon. */
export interface Face {
  id: string;
  part: string;
  x: number;
  y: number;
  size: number;
  /** What is behind it: the control's own middle and size, round or not. */
  plate: { x: number; y: number; size: number; round: boolean } | null;
}

const DARK = 'rgba(24,24,27,.8)';
const FONT = 'system-ui,-apple-system,"Segoe UI",sans-serif';
const CSS = `
[data-scene-controls]{position:absolute;inset:0;pointer-events:none;user-select:none;-webkit-user-select:none;overflow:hidden;color:#fff;font:14px/1.4 ${FONT};--top:env(safe-area-inset-top,0px);--right:env(safe-area-inset-right,0px);--bottom:env(safe-area-inset-bottom,0px);--left:env(safe-area-inset-left,0px)}
[data-scene-controls] button{appearance:none;margin:0;padding:0;font:inherit;color:inherit;pointer-events:auto;touch-action:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
[data-scene-controls] button:focus-visible{outline:3px solid #fff;outline-offset:2px;box-shadow:0 0 0 7px #18181b}
[data-control]{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border:2px solid #fff;border-radius:50%;background:${DARK};text-align:center}
[data-control] b{font-weight:600;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-hand=touch] button[data-control]{gap:0;padding-bottom:8px}
[data-control] span{height:32px}
[data-hand=keys] [data-control],[data-hand=pad] [data-control]{border-radius:8px;gap:0}
[data-hand=keys] [data-control] span,[data-hand=pad] [data-control] span{height:24px}
[data-control] kbd{font:600 14px/1.3 ${FONT};max-width:64px;white-space:nowrap;overflow:hidden;color:#fde68a}
[data-scene-controls] button[data-control=help]{font-size:20px;font-weight:600;padding:0}
[data-control].down{background:#fff;color:#18181b}
[data-shapes] [data-control]:not([data-control=help],.stick){background:transparent}
[data-control=walk].stick{border-style:dashed;background:rgba(24,24,27,.35);opacity:.75;justify-content:flex-end;padding-bottom:4px}
[data-control=walk].stick.used{border-style:solid;opacity:1}
[data-control=walk].stick.fast{border-color:#fde047;box-shadow:0 0 16px #fde047}
[data-control=walk].stick b{background:${DARK};border-radius:8px;padding:0 8px}
[data-knob]{position:absolute;width:${SIZE.knob}px;height:${SIZE.knob}px;border-radius:50%;background:#fff;opacity:.9;box-shadow:0 0 0 2px #18181b}
[data-shapes] [data-knob]{background:transparent;box-shadow:none}
.now{animation:scene-now 1.2s ease-in-out infinite}
@keyframes scene-now{50%{box-shadow:0 0 0 8px rgba(255,255,255,.45)}}
[data-said]{position:absolute;top:calc(16px + var(--top));left:calc(72px + var(--left));right:calc(72px + var(--right));display:flex;flex-direction:column;align-items:center;gap:8px}
[data-said]>*{background:${DARK};border-radius:8px;padding:8px 12px;display:flex;gap:8px;align-items:center}
[data-said] [data-name]{font-size:20px;font-weight:600}
[data-said] [data-hint]{font-size:16px}
[data-help-list]{position:absolute;top:calc(72px + var(--top));right:calc(16px + var(--right));max-height:calc(100% - 88px - var(--top) - var(--bottom));max-width:calc(100% - 32px);box-sizing:border-box;overflow:auto;pointer-events:auto;background:#18181b;border:2px solid #fff;border-radius:12px;padding:12px 16px;z-index:1}
[data-help-list] div{display:flex;gap:12px;align-items:center;min-height:32px}
[data-aim]{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;box-sizing:border-box;border-radius:50%;background:#fff;border:1px solid #18181b}
@media (prefers-reduced-motion:reduce){.now{animation:none;outline:3px solid #fff;outline-offset:3px}}
${WAYS_CSS}`;

export class ControlsOverlay {
  readonly root = document.createElement('div');
  /** Where shapes go, when shapes are asked for. */
  readonly faces: Face[] = [];
  private readonly parts = new Map<string, HTMLElement>();
  private readonly said = document.createElement('div');
  private readonly knob = document.createElement('div');
  private last = '';
  private rest: Box | null = null;
  private stickWords = true;

  constructor(
    private readonly canvas: HTMLElement,
    readonly hands: Hands,
    private readonly onHelp: () => void
  ) {
    const style = document.createElement('style');
    style.textContent = CSS;
    this.root.dataset.sceneControls = '';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Controls');
    this.said.dataset.said = '';
    // Said once each time it changes, without taking anybody away from what they are doing.
    this.said.setAttribute('role', 'status');
    this.knob.dataset.knob = '';
    this.knob.hidden = true;
    this.root.append(style, this.said, this.knob);
    this.root.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.parentElement?.append(this.root);
  }

  remove(): void {
    for (const id of this.parts.keys()) this.hands.release(id);
    this.root.remove();
  }

  /** What the phone keeps for itself. */
  insets(): Insets {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft } = (this.probe ??= this.makeProbe());
    return { top: parseFloat(paddingTop) || 0, right: parseFloat(paddingRight) || 0, bottom: parseFloat(paddingBottom) || 0, left: parseFloat(paddingLeft) || 0 };
  }
  private probe?: CSSStyleDeclaration;
  private makeProbe(): CSSStyleDeclaration {
    const probe = document.createElement('i');
    probe.style.cssText = 'position:absolute;visibility:hidden;padding:var(--top) var(--right) var(--bottom) var(--left)';
    this.root.append(probe);
    return getComputedStyle(probe);
  }

  /** Every so often: what there is. Nothing is touched unless something changed. */
  draw(shown: Shown): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const insets = this.insets();
    const now = JSON.stringify([shown, width, height, insets]);
    if (now === this.last) return;
    this.last = now;
    const { hand, controls, hint, help, shapes } = shown;
    const touch = hand === 'touch';
    this.root.dataset.hand = hand;
    this.root.toggleAttribute('data-shapes', shapes);

    const there = touch ? controls : controls.filter(({ words, away }) => words && !away);
    const places = placesFor(there, hand, width, height, insets);
    const place = (id: string) => places.find((one) => one.id === id);
    const keep = new Set<string>(['help']);
    this.faces.length = 0;
    this.rest = touch ? place('walk') ?? null : null;

    const helper = this.part('help', true);
    this.put(helper, place('help')!);
    helper.textContent = '?';
    helper.setAttribute('aria-label', 'Help');
    helper.setAttribute('aria-expanded', String(!!help));

    for (const one of there) {
      const box = place(one.id);
      if (!box || one.away) continue;
      keep.add(one.id);
      const stick = touch && one.id === 'walk';
      const pressed = one.id !== 'walk' && one.id !== 'run';
      const element = this.part(one.id, pressed);
      this.put(element, box);
      element.classList.toggle('stick', stick);
      element.classList.toggle('now', hint?.id === one.id);
      element.setAttribute('aria-label', one.aria);
      if (!pressed) element.setAttribute('role', 'img');
      const inside: Node[] = [];
      if (!stick) {
        const face = document.createElement('span');
        const big = touch ? 32 : 24;
        if (shapes) this.faces.push({ id: one.id, part: one.part, x: box.x + box.size / 2, y: box.y + (touch ? box.size / 2 - (one.words ? 14 : 4) : 17), size: big, plate: { x: box.x + box.size / 2, y: box.y + box.size / 2, size: box.size, round: touch } });
        else face.append(iconOf(one.icon, big));
        inside.push(face);
      }
      if (one.words) {
        const word = document.createElement('b');
        word.textContent = one.label;
        inside.push(word);
      }
      if (one.key && !touch) {
        const key = document.createElement('kbd');
        key.textContent = one.key;
        inside.push(key);
      }
      element.replaceChildren(...inside);
      if (stick) this.stickWords = one.words;
    }
    for (const [id, element] of this.parts) {
      if (keep.has(id)) continue;
      element.remove();
      this.parts.delete(id);
      this.hands.release(id);
    }

    const say = (kind: string, text: string, icon?: string) => {
      const line = document.createElement('div');
      line.dataset[kind] = '';
      if (icon) line.append(iconOf(icon, 24));
      line.append(text);
      return line;
    };
    this.said.replaceChildren(
      ...(shown.name ? [say('name', shown.name)] : []),
      ...(hint ? [say('hint', hint.text, hint.icon)] : []),
      ...(shown.aside ? [say('aside', shown.aside)] : [])
    );
    if (hint) (this.said.querySelector('[data-hint]') as HTMLElement).dataset.hint = hint.id;

    this.root.querySelector('[data-help-list]')?.remove();
    if (help) {
      const list = document.createElement('div');
      list.dataset.helpList = '';
      list.setAttribute('role', 'dialog');
      list.setAttribute('aria-label', 'Help');
      for (const { id, icon, label, how } of help) {
        const row = document.createElement('div');
        row.dataset.row = id;
        const name = document.createElement('b');
        name.textContent = label;
        row.append(iconOf(icon, 24), name, how);
        list.append(row);
      }
      list.addEventListener('click', this.onHelp);
      this.root.append(list);
    }
    this.root.querySelector('[data-aim]')?.remove();
    if (shown.aim) {
      const aim = document.createElement('div');
      aim.dataset.aim = '';
      this.root.append(aim);
    }
  }

  /** Every picture: the stick follows the thumb. */
  follow(): void {
    const { rest, hands } = this;
    const base = this.parts.get('walk');
    this.knob.hidden = !rest || !base;
    if (!rest || !base) return;
    const { stick } = hands;
    const middle = stick?.from ?? [rest.x + rest.size / 2, rest.y + rest.size / 2];
    const [dx, dy] = stick ? [stick.at[0] - stick.from[0], stick.at[1] - stick.from[1]] : [0, 0];
    const far = Math.min(1, REACH / (Math.hypot(dx, dy) || 1));
    base.style.left = `${middle[0] - rest.size / 2}px`;
    base.style.top = `${middle[1] - rest.size / 2}px`;
    base.classList.toggle('used', !!stick);
    base.classList.toggle('fast', !!stick && hands.running);
    // It has shown where it is. From then on it is under the thumb.
    const seen = !!stick || this.stickWords;
    base.style.visibility = this.knob.style.visibility = seen ? 'visible' : 'hidden';
    const at = [middle[0] + dx * far, middle[1] + dy * far];
    this.knob.style.left = `${at[0] - SIZE.knob / 2}px`;
    this.knob.style.top = `${at[1] - SIZE.knob / 2}px`;
    const i = this.faces.findIndex(({ id }) => id === 'walk');
    if (i >= 0) this.faces.splice(i, 1);
    if (seen && this.root.hasAttribute('data-shapes')) this.faces.push({ id: 'walk', part: 'walk', x: at[0], y: at[1], size: SIZE.knob, plate: null });
  }

  private put(element: HTMLElement, { x, y, size }: Box): void {
    Object.assign(element.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px` });
  }

  private part(id: string, pressed: boolean): HTMLElement {
    const old = this.parts.get(id);
    if (old) return old;
    const element = document.createElement(pressed ? 'button' : 'div');
    element.dataset.control = id;
    if (pressed) this.listen(element as HTMLButtonElement, id);
    this.parts.set(id, element);
    this.root.append(element);
    return element;
  }

  private listen(button: HTMLButtonElement, id: string): void {
    button.type = 'button';
    const press = () => {
      button.classList.add('down');
      this.hands.press(id, id);
    };
    const release = () => {
      button.classList.remove('down');
      this.hands.release(id);
    };
    if (id === 'help') {
      button.addEventListener('pointerdown', (event) => event.preventDefault()); // the scene keeps the keyboard
      button.addEventListener('click', this.onHelp);
      return;
    }
    // A move is made when it is pressed. A jump that waits for the finger to lift feels broken.
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.pointerType === 'touch') this.hands.hand = 'touch';
      navigator.vibrate?.(10);
      press();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
    // From a keyboard, a switch or a screen reader there is no finger to lift.
    button.addEventListener('click', (event) => {
      if (event.detail !== 0) return;
      press();
      setTimeout(release, 400);
    });
  }
}
