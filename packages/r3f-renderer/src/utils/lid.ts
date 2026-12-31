/**
 * A lid on a pot. Nothing says that it is one: what lies all round on the rim of what the water stands
 * in, and over the water, is one. Steam that meets it turns back to water and heats it. A lid that is as
 * hot as the steam lets the rest out at the rim.
 */
import { Box3, Raycaster, Vector3, type Mesh, type Object3D } from 'three';

/**
 * Steam that turns to water on something cold: watts a square metre, for each degree. 10,000 to 50,000 for a
 * film of water; the least of that, for the air that is always under a lid too.
 */
export const DEW = 10_000;
/** The rim is looked at in so many places all round. */
const ROUND = 24;
/** A gap smaller than this is none, in metres. */
const GAP = 0.005;
/** So far into the rim, from its inner side, and so far under the top of the water or over it. */
const INTO = 0.001;
const [UP, DOWN] = [new Vector3(0, 1, 0), new Vector3(0, -1, 0)];

export interface Lid {
  mesh: Mesh;
  /** How much of the way round it lies on the rim, 0 to 1. */
  closed: number;
  /** What it lies on, and with how many square metres. */
  on: Mesh;
  rim: number;
}

const first = (ray: Raycaster, from: Vector3, way: Vector3, all: Object3D[]) => (ray.set(from, way), ray.intersectObjects(all, false)[0]);

/** What closes the pot that this water stands in, if something does. */
export const lidOver = (water: Mesh, all: Mesh[]): Lid | undefined =>
  // A last film is thinner than that, and from under it is inside the floor. From over it, a full pot has no wall.
  lidFrom(-INTO, water, all) ?? lidFrom(INTO, water, all);

function lidFrom(off: number, water: Mesh, all: Mesh[]): Lid | undefined {
  const box = new Box3().setFromObject(water);
  const top = box.getCenter(new Vector3()).setY(box.max.y + off);
  const ray = new Raycaster();
  const others = all.filter((one) => one !== water && one.visible);
  const mesh = first(ray, top, UP, others)?.object as Mesh | undefined;
  if (!mesh) return undefined;
  const walls = others.filter((one) => one !== mesh);
  let [shut, rim, on]: [number, number, Mesh | undefined] = [0, 0, undefined];
  const far = 2 * new Box3().setFromObject(mesh).getSize(new Vector3()).length();
  for (let i = 0; i < ROUND; i++) {
    const turn = (2 * Math.PI * i) / ROUND;
    const way = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const wall = first(ray, top, way, walls);
    if (!wall) continue;
    const inner = wall.distance;
    const outer = far - (first(ray, top.clone().addScaledVector(way, far), way.clone().negate(), [wall.object])?.distance ?? far - inner);
    // From inside the rim up to the lid, and from there down to the rim.
    const under = first(ray, wall.point.addScaledVector(way, INTO), UP, [mesh]);
    const edge = under && first(ray, under.point.setY(under.point.y + GAP), DOWN, [wall.object]);
    if (!edge || edge.distance > 2 * GAP) continue;
    shut++;
    on = wall.object as Mesh;
    rim += (Math.PI / ROUND) * Math.max(0, outer ** 2 - inner ** 2);
  }
  return on && { mesh, closed: shut / ROUND, on, rim };
}
