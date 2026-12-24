/** HS1012: a scene's Ways (docs/proposals/ways.md). Check 9 of the controls design, and the parser under it. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';

const BAKERY = `composition "Joe's Bread" {
  object "Joe"        { geometry: "capsule" @character_controller {} @player_state {} }
  object "StarterJar" { geometry: "cylinder" @viewable { inside: [0, 0.12, 0] } }

  way "Baker" {
    icon: "chef"
    @body  { of: "Joe" }
    @view  { kind: "first_person", also: ["third_person"] }
    @moves { walk, run, crouch, interact, knead: { label: "Knead", icon: "hands", kind: "hold_or_toggle" } }
  }
  way "Starter jar" {
    icon: "jar"
    @body  { of: "StarterJar", control: "ride" }   // see from inside, no driving
    @view  { kind: "inside" }
  }
  way "Tour" {
    icon: "eye"
    @view  { kind: "overview" }
  }
  start_way: "Baker"
}`;
const check = (source: string) => validateCanonicalSource({ source, surface: 'holo' });
const said = (from: string, to: string) => {
  expect(BAKERY).toContain(from);
  return check(BAKERY.replace(from, to)).errors.map(({ code, message }) => `${code}: ${message}`);
};

describe('a way block', () => {
  it('is read whole', () => {
    const { ast, errors } = parseHolo(BAKERY);
    expect(errors ?? []).toEqual([]);
    expect(ast!.startWay).toBe('Baker');
    expect(ast!.ways!.map(({ name, icon }) => [name, icon])).toEqual([['Baker', 'chef'], ['Starter jar', 'jar'], ['Tour', 'eye']]);
    const [baker, jar, tour] = ast!.ways!;
    expect(baker).toMatchObject({ body: { of: 'Joe' }, view: { kind: 'first_person', also: ['third_person'] } });
    expect(baker.moves).toEqual([
      ...['walk', 'run', 'crouch', 'interact'].map((name) => ({ name, props: {} })),
      { name: 'knead', props: { label: 'Knead', icon: 'hands', kind: 'hold_or_toggle' } },
    ]);
    expect(jar).toMatchObject({ body: { of: 'StarterJar', control: 'ride' }, view: { kind: 'inside' }, moves: [] });
    expect(tour.body).toBeUndefined();
    expect(ast!.objects.map(({ name }) => name)).toEqual(['Joe', 'StarterJar']);
  });
  it('is valid, with nothing unknown in it', () => {
    const { valid, errors, warnings } = check(BAKERY);
    expect({ valid, errors, warnings }).toEqual({ valid: true, errors: [], warnings: [] });
  });
  it('an unknown word in it is an error, not dropped', () => {
    expect(said('icon: "chef"', 'icon: "chef"\n    @veiw { kind: "free" }').join()).toMatch(/veiw/);
    expect(said('icon: "chef"', 'icon: "chef"\n    colour: "red"').join()).toMatch(/colour/);
  });
  it('a scene without one says nothing about them', () => {
    const { ast } = parseHolo('composition "A" { object "B" { geometry: "cube" } way: 3 }');
    expect(ast!.ways).toBeUndefined();
    expect(check('composition "A" { object "B" { geometry: "cube" } }').errors).toEqual([]);
  });
});

describe('a broken Way is refused in plain words', () => {
  const wrong: [string, string, string, RegExp][] = [
    ['a move with no label', 'label: "Knead", ', '', /^HS1012: Way "Baker" has the move "knead" without a label/],
    ['a blank label', 'label: "Knead"', 'label: " "', /move "knead" without a label/],
    ['a move with no icon', 'icon: "hands", ', '', /move "knead" without an icon/],
    ['a blank label on a move the language has', 'walk, run', 'walk: { label: "" }, run', /move "walk" without a label/],
    ['a misspelled move', 'walk, run', 'wlak, run', /move "wlak" without a label/],
    ['the same move twice', 'walk, run', 'walk, walk', /move "walk" twice/],
    ['a first person view with no body', '@body  { of: "Joe" }', '', /first person view but no body/],
    ['a third person view with no body', '@view  { kind: "overview" }', '@view { kind: "overview", also: ["third_person"] }', /"Tour" has a third person view but no body/],
    ['a view that is not one', 'kind: "overview"', 'kind: "sideways"', /view "sideways"/],
    ['a ride into a thing with no point to see from', '@viewable { inside: [0, 0.12, 0] }', '', /goes inside "StarterJar", which has no point/],
    ['two Ways with one name', 'way "Tour"', 'way "baker"', /"baker" is there twice/],
    ['a body that is not in the scene', 'of: "Joe"', 'of: "Jo"', /takes over "Jo", and nothing/],
    ['a control that is not one', 'control: "ride"', 'control: "push"', /control "push"/],
    ['a lock that is not one', 'way "Tour" {', 'way "Tour" { locked_until: "later"', /"Tour" is locked until "later", which can never happen/],
    ['a lock on a thing that is not there', 'way "Tour" {', 'way "Tour" { locked_until: "reach:Moon"', /gets to "Moon", and nothing/],
    ['a lock on using a thing that does nothing', 'way "Tour" {', 'way "Tour" { locked_until: "use:Joe"', /uses "Joe", which does nothing/],
    ['a lock on a move nobody can make', 'way "Tour" {', 'way "Tour" { locked_until: "move:fly"', /does "fly", and no open Way/],
    ['a lock on the Way people start in', 'way "Baker" {', 'way "Baker" { locked_until: "reach:StarterJar"', /"Baker" is locked, and people start in it/],
    ['a start that is not there', 'start_way: "Baker"', 'start_way: "Bakr"', /starts in the Way "Bakr"/],
  ];
  for (const [what, from, to, message] of wrong) {
    it(what, () => {
      const all = said(from, to);
      expect(all.some((one) => message.test(one)), all.join('\n')).toBe(true);
    });
  }
  it('and says which line', () => {
    const [error] = check(BAKERY.replace('label: "Knead", ', '')).errors;
    expect(error).toMatchObject({ line: 5, code: 'HS1012' });
    expect(error.suggestion).toBeTruthy();
  });
  it('a lock that can be opened is fine', () => {
    for (const lock of ['reach:StarterJar', 'move:walk', 'move:knead']) expect(said('way "Tour" {', `way "Tour" { locked_until: "${lock}"`), lock).toEqual([]);
  });
  it("the visitor's own body needs no name, and any @viewable thing can be ridden", () => {
    expect(said('@body  { of: "Joe" }', '@body {}')).toEqual([]);
    expect(said('{ of: "StarterJar", control: "ride" }', '{ of_any: "@viewable", control: "ride" }')).toEqual([]);
  });
});
