/** `ui Name { panel "Title" { ... } }`: read inside a composition and after it. */
import { expect, it } from 'vitest';
import { parseHolo } from '../HoloCompositionParser';
import type { HoloPanel } from '../HoloCompositionTypes';

const PANEL = `ui Controls {
  panel "Lamp" {
    section "Light" {
      text "Power" { value: () => \`\${Lamp.power.toFixed(1)} W\` }
      text "Note" { value: "warm" }
      slider "Dim" { min: 0.0, max: 1.0, value: 0.5, step: 0.1, onChange: (v) => { Lamp.power = v; } }
      button "Off" -> () { Lamp.power = 0; state.n += 1 }
      dropdown "Tone" {
        options: ["warm", "cold"],
        value: "warm",
        onChange: (value) => {
          if (value == "cold") { Lamp.power = 2 }
        }
      }
    }
  }
}`;

const words = (warnings: { message: string }[] = []) => warnings.map(({ message }) => message);
const outline = (panel: HoloPanel): unknown[] => [
  panel.kind,
  panel.label,
  panel.properties.map(({ key, value }) => [key, value]),
  panel.handlers.map(({ event, parameters, body }) => [
    event,
    parameters.map(({ name }) => name).join(),
    body.map(({ type }) => type).join(),
  ]),
  panel.parts.map(outline),
];

const READ = [
  'panel',
  'Lamp',
  [],
  [],
  [
    [
      'section',
      'Light',
      [],
      [],
      [
        ['text', 'Power', [], [['value', '', 'ReturnStatement']], []],
        ['text', 'Note', [['value', 'warm']], [], []],
        [
          'slider',
          'Dim',
          [
            ['min', 0],
            ['max', 1],
            ['value', 0.5],
            ['step', 0.1],
          ],
          [['onChange', 'v', 'Assignment']],
          [],
        ],
        ['button', 'Off', [], [['onClick', '', 'Assignment,Assignment']], []],
        [
          'dropdown',
          'Tone',
          [
            ['options', ['warm', 'cold']],
            ['value', 'warm'],
          ],
          [['onChange', 'value', 'IfStatement']],
          [],
        ],
      ],
    ],
  ],
];

it.each([
  ['inside the composition', `composition "T" {\n${PANEL}\nobject "Lamp" { power: 1 }\n}`],
  ['after it', `composition "T" {\nobject "Lamp" { power: 1 }\n}\n\n${PANEL}\n`],
  ['with no composition around it', `object "Lamp" { power: 1 }\n${PANEL}`],
])('a panel is read %s', (_, source) => {
  const { success, ast, errors, warnings } = parseHolo(source);
  expect([success, errors, words(warnings)]).toEqual([true, [], []]);
  expect(ast!.panels!.map(outline)).toEqual([READ]);
  expect(ast!.objects.map(({ name }) => name)).toEqual(['Lamp']);
  // Exports look at `ui` first and at the things only when there is none.
  expect(ast!.ui).toBeUndefined();
});

it('several panels are all kept, in the order they are written', () => {
  const { ast } = parseHolo(
    'composition "T" {\nui A { panel "1" { } panel "2" { } }\n}\nui B { panel "3" { } }\nui "C" { panel "4" { } }'
  );
  expect(ast!.panels!.map(({ label }) => label)).toEqual(['1', '2', '3', '4']);
});

it('the older `ui { element ... }` is read as before, and now after the composition too', () => {
  const old = 'ui { element "Score" { text: "0" } }';
  const inside = parseHolo(`composition "T" {\n${old}\n}`).ast!;
  const after = parseHolo(`composition "T" { }\n${old}`).ast!;
  for (const { ui, panels } of [inside, after]) {
    expect(ui!.elements.map(({ name }) => name)).toEqual(['Score']);
    expect(panels).toBeUndefined();
  }
});

it.each([
  ['a text', 'text "Bad" { value: () => 1 + * 2 }'],
  ['a text over more lines', 'text "Bad" {\nvalue: () => max(\n1 + * 2, {\na: 1 }\n)\n}'],
  ['a block', 'text "Bad" { value: () => { return ) } }'],
  ['a slider', 'slider "Bad" { onChange: (v) => { v = = 1 } }'],
  ['a button', 'button "Bad" -> () { x = = 1 }'],
])('steps of %s that do not read are named, and the rest of the panel is kept', (_, bad) => {
  for (const [before, after] of [
    ['composition "T" {\n', '\n}'],
    ['composition "T" { }\n', ''],
  ]) {
    const { success, ast, warnings } = parseHolo(
      `${before}ui A { panel "P" {\n${bad}\nbutton "Next" -> () { state.n = 1 }\n} }${after}`
    );
    expect(success).toBe(true);
    expect(words(warnings)).toEqual([expect.stringMatching(/"Bad" does is skipped/)]);
    const [first, next] = ast!.panels![0].parts;
    expect([first.label, first.handlers]).toEqual(['Bad', []]);
    expect([next.label, next.handlers.length]).toEqual(['Next', 1]);
  }
});

it('a word that no panel has is left out by name, with what is in it', () => {
  const { ast, warnings } = parseHolo(
    'composition "T" { }\nui A { panel "P" {\nhologram "Big" { text "In" { value: "x" } }\ntext "Out" { value: "y" }\n} }'
  );
  expect(words(warnings)).toEqual(['A panel has no "hologram", so "Big" is left out']);
  expect(ast!.panels![0].parts.map(({ label }) => label)).toEqual(['Out']);
});

it('a whole ui that does not read is named, and the one after it is kept', () => {
  const { success, ast, warnings } = parseHolo(
    'composition "T" { }\nui A { panel "P" { 5 5 } }\nui B { panel "Q" { } }'
  );
  expect(success).toBe(true);
  expect(words(warnings)).toEqual([expect.stringMatching(/^This "ui" is skipped/)]);
  expect(ast!.panels!.map(({ label }) => label)).toEqual(['Q']);
});

it('what else stands after the composition is said to be unread, once', () => {
  const { success, ast, warnings } = parseHolo(
    'composition "T" { }\nobject "B" { color: "red" }\nzzz\nui A { panel "P" { } }'
  );
  expect([success, ast!.objects, ast!.panels!.length]).toEqual([true, [], 1]);
  expect(warnings).toEqual([
    {
      message:
        'Nothing from "object" on is read, apart from panels: the composition ends before it',
      loc: { line: 2, column: 1 },
    },
  ]);
  expect(words(parseHolo('composition "T" { }\n// a note\n\n').warnings)).toEqual([]);
});

it('a file that breaks off early is not also said to end early', () => {
  const { errors, warnings } = parseHolo('composition "T" { object { } } }\n}\n}');
  expect(errors.length).toBeGreaterThan(0);
  expect(words(warnings)).toEqual([]);
});
