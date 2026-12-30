/** The panels of a scene, `ui Name { panel "Title" { ... } }`, as plain page parts over the picture. */
import type { HoloEventHandler, HoloPanel } from '@holoscript/core';

/** What the panels ask of the scene they stand in. */
export interface PanelScene {
  /** What a text comes to now, or undefined when a value it needs is not there. */
  read(steps: HoloEventHandler): string | undefined;
  /** Runs what a button or a slider does. */
  run(steps: HoloEventHandler, value?: unknown): void;
}

/** What a readout says while the value behind it is not there. */
const NO_VALUE = '\u2014';

/** Below this width a panel starts closed, so that it does not hide the scene. */
const NARROW = 600;

/** How long a readout may stand before it is looked at again, in milliseconds. */
const LOOK_AGAIN = 100;

export class ScenePanels {
  private readonly root: HTMLElement;
  private readonly live: Array<() => void> = [];
  private lookedAt = -Infinity;

  constructor(
    private readonly parent: HTMLElement,
    panels: HoloPanel[],
    private readonly scene: PanelScene
  ) {
    this.root = this.make('div', '', {
      position: 'absolute',
      top: '12px',
      right: '12px',
      width: 'min(320px, calc(100% - 24px))',
      maxHeight: 'calc(100% - 24px)',
      overflow: 'auto',
      zIndex: '20',
      font: '14px/1.4 system-ui, sans-serif',
      color: '#f2f4f8',
    });
    this.root.className = 'holo-panels';
    // What is done in a panel is not also done to the scene behind it.
    for (const kind of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'wheel']) {
      this.root.addEventListener(kind, (event) => event.stopPropagation());
    }
    this.root.append(...panels.map((panel) => this.build(panel)));
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    parent.append(this.root);
    this.refresh(performance.now());
  }

  /** Looks at every readout again, unless that was only just done. */
  tick(now: number): void {
    if (now - this.lookedAt >= LOOK_AGAIN) this.refresh(now);
  }

  dispose(): void {
    this.root.remove();
    this.live.length = 0;
  }

  private refresh(now: number): void {
    this.lookedAt = now;
    for (const look of this.live) look();
  }

  private act(panel: HoloPanel, words: string[], value?: unknown): void {
    const steps = panel.handlers.find(({ event }) => words.includes(event));
    if (steps) this.scene.run(steps, value);
    this.refresh(this.lookedAt);
  }

  private make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = '',
    style: Partial<CSSStyleDeclaration> = {}
  ): HTMLElementTagNameMap[K] {
    const made = document.createElement(tag);
    if (text) made.textContent = text;
    Object.assign(made.style, style);
    return made;
  }

  private build(panel: HoloPanel): HTMLElement {
    switch (panel.kind) {
      case 'panel':
      case 'section':
        return this.group(panel);
      case 'text':
        return this.readout(panel);
      case 'button':
        return this.button(panel);
      default:
        return this.control(panel);
    }
  }

  private group(panel: HoloPanel): HTMLElement {
    const outer = panel.kind === 'panel';
    const box = this.make('details', '', {
      background: outer ? 'rgba(16, 20, 30, 0.88)' : 'transparent',
      borderRadius: outer ? '12px' : '0',
      borderTop: outer ? 'none' : '1px solid rgba(255, 255, 255, 0.14)',
      padding: outer ? '4px 14px' : '0',
      marginBottom: outer ? '8px' : '0',
    });
    box.open = !outer || !(this.parent.clientWidth && this.parent.clientWidth < NARROW);
    const title = this.make('summary', panel.label, {
      cursor: 'pointer',
      padding: '10px 0',
      fontWeight: '600',
      fontSize: outer ? '16px' : '14px',
    });
    box.append(title, ...panel.parts.map((part) => this.build(part)));
    return box;
  }

  /** One line: what it is, and `end` across from it. */
  private row(label: string, end: HTMLElement, tag: 'div' | 'label' = 'div'): HTMLElement {
    const row = this.make(tag, '', {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '4px 12px',
      minHeight: '36px',
    });
    row.append(this.make('span', label), end);
    return row;
  }

  private readout(panel: HoloPanel): HTMLElement {
    const value = this.make('span', '', { fontVariantNumeric: 'tabular-nums', textAlign: 'right' });
    const steps = panel.handlers.find(({ event }) => event === 'value');
    const written = this.written(panel, 'value') ?? this.written(panel, 'text');
    const look = () => {
      const now = steps ? this.scene.read(steps) : written;
      const text = now === undefined || now === null ? NO_VALUE : String(now);
      if (value.textContent !== text) value.textContent = text;
    };
    if (steps) this.live.push(look);
    look();
    return this.row(panel.label, value);
  }

  private button(panel: HoloPanel): HTMLElement {
    const button = this.make('button', panel.label, {
      display: 'block',
      width: '100%',
      minHeight: '44px',
      margin: '6px 0',
      border: '1px solid rgba(255, 255, 255, 0.28)',
      borderRadius: '8px',
      background: 'rgba(255, 255, 255, 0.1)',
      color: 'inherit',
      font: 'inherit',
      cursor: 'pointer',
    });
    button.type = 'button';
    button.addEventListener('click', () => this.act(panel, ['onClick', 'on_click']));
    return button;
  }

  /** A slider, a tick box, a list to choose from or a colour. */
  private control(panel: HoloPanel): HTMLElement {
    const given = this.written(panel, 'value');
    const changed = (value: unknown) => this.act(panel, ['onChange', 'on_change'], value);

    if (panel.kind === 'dropdown') {
      const options = this.written(panel, 'options');
      const choices: unknown[] = Array.isArray(options) ? options : [];
      const list = this.make('select', '', { font: 'inherit', minHeight: '36px', maxWidth: '60%' });
      list.append(...choices.map((choice) => this.make('option', String(choice))));
      list.selectedIndex = choices.indexOf(given);
      list.addEventListener('change', () => changed(choices[list.selectedIndex]));
      return this.row(panel.label, list, 'label');
    }

    const input = this.make('input', '', { accentColor: '#6ea8fe' });
    if (panel.kind === 'checkbox') {
      input.type = 'checkbox';
      input.checked = given === true;
      Object.assign(input.style, { width: '22px', height: '22px' });
      input.addEventListener('change', () => changed(input.checked));
      return this.row(panel.label, input, 'label');
    }
    if (panel.kind === 'color_picker') {
      input.type = 'color';
      if (typeof given === 'string') input.value = given;
      input.addEventListener('input', () => changed(input.value));
      return this.row(panel.label, input, 'label');
    }

    input.type = 'range';
    // The ends and the step come first: a value outside the ends of now would be cut to them.
    for (const key of ['min', 'max', 'step', 'value'] as const) {
      const value = this.written(panel, key);
      if (typeof value === 'number') input[key] = String(value);
    }
    Object.assign(input.style, { width: '100%', height: '28px', margin: '0' });
    const says = this.make('output', input.value, { fontVariantNumeric: 'tabular-nums' });
    input.addEventListener('input', () => {
      says.textContent = input.value;
      changed(Number(input.value));
    });
    const row = this.row(panel.label, says, 'label');
    row.append(input);
    return row;
  }

  private written(panel: HoloPanel, key: string): unknown {
    return panel.properties.find((property) => property.key === key)?.value;
  }
}
