/** A channel is kept wherever it is written, with all that it says. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../HoloCompositionParser';

const VEIN = 'channel Vein { from: "heart" to: Leg capacity: 5 }';
const KEPT = { type: 'Channel', name: 'Vein', from: 'heart', to: 'Leg', capacity: 5 };
const said = (channels: readonly object[] = []) => channels.map((one) => ({ ...one, loc: undefined }));
function read(inside: string) {
  const { ast, errors } = parseHolo(`composition "C" {\n${inside}\n}`);
  return { ast: ast!, errors: errors.map(({ message }) => message) };
}

describe('a channel inside', () => {
  it('an object is kept there, and is no setting of it', () => {
    const { ast, errors } = read(`object "House" { geometry: "box"\n ${VEIN}\n color: "#ff0000" }\n object "Next" { geometry: "box" }`);
    expect(errors).toEqual([]);
    const [house, next] = ast.objects;
    expect(said(house.channels)).toEqual([KEPT]);
    expect(house.properties.map(({ key }) => key)).toEqual(['geometry', 'color']);
    expect(next.channels).toBeUndefined();
    expect(ast.channels).toBeUndefined();
  });

  it('a template is kept on the template, once for all that is made with it', () => {
    const { ast, errors } = read(`template "Cow" { geometry: "box"\n ${VEIN}\n color: "#ff0000" }\n object "Bessie" using "Cow" {}`);
    expect(errors).toEqual([]);
    const [cow] = ast.templates;
    expect(said(cow.channels)).toEqual([KEPT]);
    expect(cow.properties.map(({ key }) => key)).toEqual(['geometry', 'color']);
    expect(cow.directives).toEqual([]);
    expect(ast.objects[0].channels).toBeUndefined();
  });

  it('a part of a template, or a thing in a repeat, is kept there', () => {
    const { ast, errors } = read(`template "Cow" { object "Trunk" { ${VEIN} } }\n repeat 2 { move: [1, 0, 0]\n object "House" { position: [0, 0, 0]\n ${VEIN} } }`);
    expect(errors).toEqual([]);
    expect(said(ast.templates[0].children![0].channels)).toEqual([KEPT]);
    expect(ast.objects.map(({ channels }) => said(channels))).toEqual([[KEPT], [KEPT]]);
  });

  it('a spatial group is kept there, and what follows it is read', () => {
    const { ast, errors } = read(`spatial_group "Barn" { ${VEIN}\n object "Cow" { geometry: "box" } }`);
    expect(errors).toEqual([]);
    const [barn] = ast.spatialGroups;
    expect(said(barn.channels)).toEqual([KEPT]);
    expect(barn.objects.map(({ name }) => name)).toEqual(['Cow']);
  });

  it('is kept when there are several, or when one says nothing more than its name', () => {
    const { ast, errors } = read(`object "House" { channel Hot\n channel "Cold water" { capacity: 2 }\n color: "#ff0000" }`);
    expect(errors).toEqual([]);
    expect(said(ast.objects[0].channels)).toEqual([
      { type: 'Channel', name: 'Hot' },
      { type: 'Channel', name: 'Cold water', capacity: 2 },
    ]);
  });

  it('is only a word where it is followed by ":" or a bracket', () => {
    const { ast, errors } = read(`object "Radio" { channel: 5 }\n object "Set" { channel { band: "fm" } }`);
    expect(errors).toEqual([]);
    expect(ast.objects.map(({ properties, channels }) => [properties.map(({ key, value }) => [key, value]), channels])).toEqual([
      [[['channel', 5]], undefined],
      [[['channel', { band: 'fm' }]], undefined],
    ]);
  });
});

describe('what a channel says', () => {
  it('is kept whatever kind of value it is, and never becomes the next setting', () => {
    const { ast, errors } = read('channel Q { from: "a", open: true, shut: false\n sizes: [1, -2] low: -3 none: null to: b }');
    expect(errors).toEqual([]);
    expect(said(ast.channels)).toEqual([
      { type: 'Channel', name: 'Q', from: 'a', to: 'b', metadata: { open: true, shut: false, sizes: [1, -2], low: -3, none: null } },
    ]);
  });

  it('is an error when it has no ":", which names the channel and the word', () => {
    const { errors } = read('channel Q { capacity 5 }');
    expect(errors[0]).toContain('channel "Q"');
    expect(errors[0]).toContain('"capacity"');
  });

  it('is kept when it is not what was meant: a capacity that is no number', () => {
    expect(said(read('channel Q { capacity: "many" }').ast.channels)).toEqual([{ type: 'Channel', name: 'Q', metadata: { capacity: 'many' } }]);
  });
});
