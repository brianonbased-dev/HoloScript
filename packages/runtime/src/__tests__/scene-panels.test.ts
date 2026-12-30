/** The panels of a scene, on a real page: read, pressed and moved as a person would. */
// @ts-expect-error it comes without types
import { JSDOM } from 'jsdom';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { eventBus } from '../events';

let runtime: BrowserRuntime;
let warned: MockInstance;
let said: MockInstance;
let now: number;
let page: Window & typeof globalThis;

beforeEach(() => {
  page = new JSDOM('<body></body>').window;
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('getComputedStyle', page.getComputedStyle);
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  said = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  runtime.dispose();
  eventBus.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const source = (parts: string) => `composition "T" {
state { n: 0, got: "", list: [1, 2] }
template "Kind" { gauge: { low: 1, high: 9 } }
object "Knob" using "Kind" { geometry: "cube"
  position: [1, 2, 3]
  knob: { angle: 135, name: "abc", marks: [5, 6], inner: { deep: 1 }, odd: { toString: 1 } } }
object "Other" using "Kind" { geometry: "cube" }
}
ui Controls { panel "Main" {
${parts}
} }`;

const show = async (parts: string, width = 900) => {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: width });
  document.body.append(container);
  runtime = createRuntime({
    mode: 'manual',
    container,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { domElement: document.createElement('canvas'), dispose() {} } as never,
  }) as BrowserRuntime;
  await runtime.load(source(parts));
  return container;
};
const row = (label: string) =>
  [...document.querySelectorAll('.holo-panels span')].find((at) => at.textContent === label)!
    .parentElement!;
const says = (label: string) => row(label).children[1].textContent;
const press = (label: string) =>
  [...document.querySelectorAll('button')].find((at) => at.textContent === label)!.click();
const wait = (time: number) => {
  now += time;
  runtime.update(time / 1000);
};

it.each([
  ['`${Knob.knob.angle.toFixed(1)}°`', '135.0°'],
  ['Knob.knob.marks[1]', '6'],
  ['Knob.knob.marks.length', '2'],
  ['Knob.knob.name.length', '3'],
  ['Knob.knob.inner.deep + Knob.gauge.high', '10'],
  ['Knob.position[2]', '3'],
  ['state.list.length', '2'],
  ['Knob.knob.angle > 100 ? "far" : "near"', 'far'],
  ['Knob.knob.gone || "None"', 'None'],
  ['0', '0'],
  ['false', 'false'],
  // What is not there is not made into words.
  ['Knob.knob.gone', '—'],
  ['Knob.gone.at.all', '—'],
  ['Nothing.here', '—'],
  ['`${Knob.knob.gone}°`', '—'],
  ['`${Knob.knob.gone.toFixed(1)}°`', '—'],
  ['Knob.knob.gone * 2', '—'],
  ['Knob.knob.gone > 3 ? "far" : "near"', '—'],
  ['Knob.knob.angle.toFixed(500)', '—'],
  ['Knob["constructor"]', '—'],
  ['Knob.knob', '—'],
  ['Knob.knob.odd', '—'],
  ['"" + Knob.knob.odd', '—'],
])('a readout of %s says %s', async (value, text) => {
  await show(`text "It" { value: () => ${value} }`);
  expect(says('It')).toBe(text);
  wait(500);
  expect(says('It')).toBe(text);
  expect([warned.mock.calls, said.mock.calls]).toEqual([[], []]);
});

it('a readout with steps gives what they return, and a plain one what is written', async () => {
  await show(
    'text "Steps" { value: () => {\nlet a = Knob.knob.angle\nif (a > 100) { return "wide" }\nreturn "slim"\n} }\ntext "Plain" { value: "as is" }\ntext "Empty" { }'
  );
  expect([says('Steps'), says('Plain'), says('Empty')]).toEqual(['wide', 'as is', '—']);
});

it('a button does its steps, and the readouts follow at once', async () => {
  await show(
    'text "Angle" { value: () => Knob.knob.angle }\nbutton "Zero" -> () { Knob.knob.angle = 0; Knob.knob.inner.deep += 4; state.n += 1 }\ntext "Deep" { value: () => Knob.knob.inner.deep }'
  );
  press('Zero');
  expect([says('Angle'), says('Deep'), runtime.getState().n]).toEqual(['0', '5', 1]);
  press('Zero');
  expect([says('Deep'), runtime.getState().n]).toEqual(['9', 2]);
});

it('a change in a block is there for all that reads the block', async () => {
  await show(
    'button "Set" -> () { Knob.knob.angle = 5\nKnob.knob.marks[0] = 9 }\ntext "Whole" { value: () => { let k = Knob.knob\nreturn k.angle } }\ntext "Marks" { value: () => Knob.knob.marks }'
  );
  expect([says('Whole'), says('Marks')]).toEqual(['135', '5,6']);
  press('Set');
  expect([says('Whole'), says('Marks')]).toEqual(['5', '9,6']);
});

it('a readout follows what changes elsewhere, some ten times a second', async () => {
  await show('text "N" { value: () => state.n }');
  runtime.setState('n', 7);
  wait(50);
  expect(says('N')).toBe('0');
  wait(50);
  expect(says('N')).toBe('7');
});

it('what one thing has from its template is its own', async () => {
  await show(
    'button "Up" -> () { Knob.gauge.high = 10 }\ntext "A" { value: () => Knob.gauge.high }\ntext "B" { value: () => Other.gauge.high }'
  );
  press('Up');
  expect([says('A'), says('B')]).toEqual(['10', '9']);
});

it('a thing that has moved says where it is now', async () => {
  await show(
    'button "Go" -> () { Knob.position.x = 8 }\ntext "X" { value: () => Knob.position[0] }'
  );
  press('Go');
  expect(says('X')).toBe('8');
});

it('a slider gives its number, within its ends', async () => {
  await show(
    'slider "Far" { min: 200, max: 400, value: 300, step: 50, onChange: (v) => { state.got = v; Knob.knob.angle = v + 1 } }\ntext "Angle" { value: () => Knob.knob.angle }'
  );
  const input = row('Far').querySelector('input')!;
  expect([input.type, input.value, says('Far')]).toEqual(['range', '300', '300']);
  input.value = '350';
  input.dispatchEvent(new page.Event('input', { bubbles: true }));
  expect([runtime.getState().got, says('Far'), says('Angle')]).toEqual([350, '350', '351']);
});

it('a tick box gives true and false, a list what is chosen, a colour its colour', async () => {
  await show(
    'checkbox "On" { value: true, onChange: (v) => { state.got = v } }\ndropdown "Size" { options: [1, 2.5, "big"], value: 2.5, onChange: (v) => { state.got = v } }\ncolor_picker "Hue" { value: "#ff0000", on_change: (v) => { state.got = v } }'
  );
  const got = () => runtime.getState().got;
  const [box, list, hue] = [
    row('On').querySelector('input')!,
    row('Size').querySelector('select')!,
    row('Hue').querySelector('input')!,
  ];
  expect([box.checked, list.value, hue.value]).toEqual([true, '2.5', '#ff0000']);
  box.click();
  expect(got()).toBe(false);
  box.click();
  expect(got()).toBe(true);
  list.selectedIndex = 0;
  list.dispatchEvent(new page.Event('change'));
  expect(got()).toBe(1);
  hue.value = '#00ff00';
  hue.dispatchEvent(new page.Event('input'));
  expect(got()).toBe('#00ff00');
});

it('a step that fails is named, and the steps and buttons after it work', async () => {
  await show(
    'button "Bad" -> () { let f = v => f(v)\nf(1)\nstate.n = 5 }\nbutton "Unknown" -> () { Knob.knob.nope() }\ntext "Gap" { value: () => Knob.gone.nope() }\nbutton "Good" -> () { state.n = 1 }\nbutton "Bare" -> () { }'
  );
  press('Bad');
  expect(said.mock.calls.flat().join(' ')).toContain('without an end');
  expect(runtime.getState().n).toBe(5);
  press('Unknown');
  expect(warned.mock.calls.flat().join(' ')).toContain('Unknown method call');
  press('Good');
  press('Bare');
  expect(runtime.getState().n).toBe(1);
});

it('sections stand in their panel, which starts closed on a narrow page', async () => {
  await show('section "S" { button "In" -> () { } }');
  const [panel, section] = document.querySelectorAll('details');
  expect([panel.open, section.open, section.parentElement === panel]).toEqual([true, true, true]);
  expect(section.querySelector('button')!.textContent).toBe('In');
  runtime.dispose();
  document.body.innerHTML = '';
  await show('text "T" { value: "x" }', 390);
  expect(document.querySelector('details')!.open).toBe(false);
});

it('what is written is shown as writing, never run as page code', async () => {
  await show('text "<b>T</b>" { value: () => "<img src=x>" }\nbutton "<i>B</i>" -> () { }');
  expect(document.querySelectorAll('.holo-panels :is(b, i, img)').length).toBe(0);
  expect(says('<b>T</b>')).toBe('<img src=x>');
});

it('a key pressed in a panel does not also steer the scene', async () => {
  const container = await show('slider "S" { min: 0, max: 1 }');
  const heard = vi.fn();
  container.addEventListener('keydown', heard);
  row('S')
    .querySelector('input')!
    .dispatchEvent(new page.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  expect(heard).not.toHaveBeenCalled();
});

it('the next scene takes the panels away, and so does the end', async () => {
  await show('text "Old" { value: "x" }');
  await runtime.load(source('text "New" { value: "y" }'));
  expect(document.querySelectorAll('.holo-panels').length).toBe(1);
  expect(says('New')).toBe('y');
  await runtime.load('composition "Bare" { }');
  expect(document.querySelector('.holo-panels')).toBeNull();
  await runtime.load(source(''));
  runtime.dispose();
  expect(document.querySelector('.holo-panels')).toBeNull();
});
