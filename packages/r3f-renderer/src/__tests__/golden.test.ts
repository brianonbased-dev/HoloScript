/**
 * Golden examples for things you can touch: small scenes whose answers were worked out on paper first
 * (examples/golden/README.md). They are read from the file, compiled and let go, as Studio does.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, MathUtils, Mesh, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { Falling } from '../utils/falling';
import { bodyOf } from '../utils/sceneBodies';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const file = (name: string) => readFileSync(fileURLToPath(new URL(`../../../../examples/${name}`, import.meta.url)), 'utf8');
function compiled(text: string): Node {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return new SceneIRCompiler().compileComposition(ast!) as unknown as Node;
}

/** The scene, drawn and let go. */
function open(text: string) {
  const root = new Scene();
  for (const { id, props } of all(compiled(text))) {
    if (!['box', 'cube', 'sphere'].includes(props.hsType)) continue;
    const ball = props.hsType === 'sphere';
    const mesh = new Mesh(ball ? new SphereGeometry(...(props.args as Three)) : new BoxGeometry(1, 1, 1));
    if (!ball) mesh.scale.set(...(props.scale as Three));
    mesh.position.set(...(props.position as Three));
    if (props.rotation) mesh.rotation.set(...((props.rotation as Three).map(MathUtils.degToRad) as Three));
    mesh.userData = { nodeId: id, body: bodyOf(props) };
    root.add(new Group().add(mesh));
  }
  const falling = new Falling();
  const place = (id: string) => {
    let found!: Mesh;
    root.traverse((one) => void (one.userData.nodeId === id && (found = one as Mesh)));
    return found.getWorldPosition(new Vector3());
  };
  return { root, place, on: (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) falling.update(root, 1 / 60); } };
}

/**
 * Worked out with a pencil, not read off a run. The physics starts half a step late, so 0.4972 s have gone by
 * after half a second. `loses` is what the house takes off anything that rolls: 0.35 m/s² and 0.4 of its speed, a guess.
 */
const [G, T] = [9.81, 0.4972];
const [sin, cos] = [(a: number) => Math.sin((a * Math.PI) / 180), (a: number) => Math.cos((a * Math.PI) / 180)];
const goes = (pull: number) => (pull * T * T) / 2;
const loses = (pull: number) => ((pull - 0.35) / 0.4) * (T - (1 - Math.exp(-0.4 * T)) / 0.4);

describe('golden: slopes', () => {
  const scene = open(file('golden/slopes.holo'));
  const names = ['Block that holds', 'Block that slides', 'Apple that rolls', 'Apple that slips', 'Apple that falls'];
  const before = names.map(scene.place);
  scene.on(0.5);
  const went = (name: string) => scene.place(name).distanceTo(before[names.indexOf(name)]);
  /** As near to the paper as this, in hundredths of it. */
  const near = (name: string, paper: number, percent: number) => {
    expect(went(name), name).toBeGreaterThan(paper * (1 - percent / 100));
    expect(went(name), name).toBeLessThan(paper * (1 + percent / 100));
  };
  it('P1 the paper says what it says', () => {
    expect([goes(G), goes(G * (sin(35) - 0.5 * cos(35))), loses((5 / 7) * G * sin(20)), loses(G * (sin(30) - 0.05 * cos(30)))].map((n) => +n.toFixed(3))).toEqual([1.213, 0.199, 0.237, 0.478]);
  });
  it('P2 an apple falls as anything does', () => near('Apple that falls', goes(G), 1));
  // tan 20° is 0.36, and wood holds on to wood by 0.5.
  it('P3 a wooden block stays on a gentle wooden slope', () => expect(went('Block that holds')).toBeLessThan(0.0005));
  it('P4 and slides down a steep one', () => near('Block that slides', goes(G * (sin(35) - 0.5 * cos(35))), 1));
  // Two sevenths of the pull goes into turning it.
  it('P5 an apple rolls down the gentle one', () => near('Apple that rolls', loses((5 / 7) * G * sin(20)), 4));
  // To roll on a slope of 30° it needs 2/7 of tan 30°, or 0.16. Ice gives 0.05.
  it('P6 and slips on ice, where it cannot get hold', () => near('Apple that slips', loses(G * (sin(30) - 0.05 * cos(30))), 4));
});

/** What the language makes of our fruit and wood. Any change to these is to be looked at before it is taken. */
describe('golden: what the scenes are compiled to', () => {
  it.each(['golden/slopes', 'fruit/bowl', 'fruit/together', 'fruit/orange', 'fruit/strawberry', 'damp/after-the-flood', 'damp/cellar', 'damp/creeping', 'damp/deathwatch', 'damp/forgotten'])('%s', async (name) => {
    await expect(JSON.stringify(compiled(file(`${name}.holo`)), null, 1) + '\n').toMatchFileSnapshot(`./golden/${name.replace('/', '-')}.json`);
  });
});
