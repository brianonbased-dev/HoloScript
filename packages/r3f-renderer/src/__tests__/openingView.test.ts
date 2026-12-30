/**
 * Where a scene is seen from when it opens and does not say: real three.js things and camera, and
 * the page's own place (holo/window.holo in studio-fresh), on a laptop and on a phone.
 */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, SphereGeometry, Vector3 } from 'three';
import { openingView, type Lens, type Three, type View } from '../utils/openingView';

const PAGE: View = { position: [0, 2.5, 6], lookAt: [0, 0, 0] };
const LAPTOP: Lens = { fov: 50, aspect: 608 / 421, near: 0.1, far: 1000 };
const PHONE: Lens = { fov: 50, aspect: 342 / 400, near: 0.1, far: 1000 };

/** As MeshNode draws it: a holder, moved only by movements and falls, around the thing in its place. */
function thing(at: Three, size: Three = [1, 1, 1], more: { moved?: Three; geometry?: Mesh['geometry']; clear?: boolean; falls?: boolean } = {}) {
  const holder = new Group();
  const mesh = new Mesh(more.geometry ?? new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: !!more.clear }));
  mesh.position.set(...at);
  mesh.scale.set(...size);
  mesh.userData.body = { falls: !!more.falls };
  holder.add(mesh);
  if (more.moved) holder.position.set(...more.moved);
  return holder;
}
const sceneOf = (...things: Group[]) => new Group().add(...things);
/** Is the whole of a box in the picture? */
function whole(view: View, lens: Lens, at: Three, size: Three = [1, 1, 1]) {
  const camera = new PerspectiveCamera(lens.fov, lens.aspect, 0.1, lens.far);
  camera.position.set(...view.position);
  camera.lookAt(...view.lookAt);
  camera.updateMatrixWorld();
  return [-0.5, 0.5].every((x) => [-0.5, 0.5].every((y) => [-0.5, 0.5].every((z) => {
    const p = new Vector3(at[0] + x * size[0], at[1] + y * size[1], at[2] + z * size[2]).project(camera);
    return Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1;
  })));
}

describe('where a scene opens', () => {
  it('stays where the page looks from when everything is in the picture', () => {
    for (const lens of [LAPTOP, PHONE]) {
      expect(openingView(sceneOf(thing([0, 0.5, 0])), PAGE, lens)).toBeNull();
      expect(openingView(sceneOf(thing([0, 0.5, 0]), thing([0, 0, 0], [40, 0.1, 40])), PAGE, lens), 'a wide floor is cut off, and may be').toBeNull();
      expect(openingView(sceneOf(), PAGE, lens)).toBeNull();
    }
  });
  it('comes close to what is small, from the same side, and keeps all of it in the picture', () => {
    const jar = (at: Three) => sceneOf(thing(at, [0.11, 0.15, 0.11]), thing([0, -0.02, 0], [1.2, 0.04, 0.6]));
    for (const lens of [LAPTOP, PHONE])
      for (const at of [[0, 0.075, 0], [0.4, 0.075, 0.2]] as Three[]) {
        const view = openingView(jar(at), PAGE, lens)!;
        expect(whole(view, lens, at, [0.11, 0.15, 0.11])).toBe(true);
        const [up, on] = [view.position[1] - view.lookAt[1], view.position[2] - view.lookAt[2]];
        expect(up / on).toBeCloseTo(2.5 / 6, 1);
        expect(Math.hypot(up, on)).toBeLessThan(0.5);
      }
  });
  it('comes close to a row of small things too', () => {
    const row = sceneOf(...[-0.35, -0.21, -0.07, 0.07, 0.21, 0.35].map((x) => thing([x, 0.075, 0], [0.11, 0.15, 0.11])), thing([0, -0.02, 0], [1.6, 0.04, 0.6]));
    for (const lens of [LAPTOP, PHONE]) expect(new Vector3(...openingView(row, PAGE, lens)!.position).length()).toBeLessThan(1.7);
  });
  it('comes no closer than the lens can see or the scene allows, and stays when a small thing is not alone', () => {
    const bead = sceneOf(thing([0, 0, 0], [0.01, 0.01, 0.01]));
    const from = (said = {}) => new Vector3(...openingView(bead, PAGE, LAPTOP, said)!.position).length();
    expect(from()).toBeGreaterThan(0.2);
    expect(from({ nearest: 0.7 })).toBeCloseTo(0.7, 2);
    expect(openingView(sceneOf(thing([0, 0, 0], [0.1, 0.1, 0.1]), thing([1, 0.5, 0])), PAGE, LAPTOP)).toBeNull();
    // Dropped from high up, it is seen all the way down.
    expect(openingView(sceneOf(thing([0, 2, 0], [0.1, 0.1, 0.1], { falls: true })), PAGE, LAPTOP)).toBeNull();
  });
  it('goes back, from the same side, until things out of sight are in it', () => {
    const places: Three[] = [[-12, 1, 0], [0, 1, 0], [14, 3, -4]];
    for (const lens of [LAPTOP, PHONE]) {
      const view = openingView(sceneOf(...places.map((at) => thing(at))), PAGE, lens)!;
      for (const at of places) {
        expect(whole(PAGE, lens, places[0])).toBe(false);
        expect(whole(view, lens, at), `${at}`).toBe(true);
      }
      expect(view.position[0]).toBeCloseTo(view.lookAt[0], 3);
      const [up, on] = [view.position[1] - view.lookAt[1], view.position[2] - view.lookAt[2]];
      expect(up / on).toBeCloseTo(2.5 / 6, 2);
    }
  });
  it('fits a phone by itself: what a laptop shows whole can be cut off there', () => {
    const wide = sceneOf(thing([-2.2, 0, 0]), thing([2.2, 0, 0]));
    expect(openingView(wide, PAGE, LAPTOP)).toBeNull();
    expect(whole(openingView(wide, PAGE, PHONE)!, PHONE, [2.2, 0, 0])).toBe(true);
    const slim = { ...PHONE, aspect: 0.4 };
    expect(whole(openingView(wide, PAGE, slim)!, slim, [2.2, 0, 0])).toBe(true);
  });
  it('shows a tall thing and a thing far off to one side whole', () => {
    expect(whole(openingView(sceneOf(thing([0, 10, 0], [2, 20, 2])), PAGE, LAPTOP)!, LAPTOP, [0, 10, 0], [2, 20, 2])).toBe(true);
    expect(whole(openingView(sceneOf(thing([200, 0, 50])), PAGE, PHONE)!, PHONE, [200, 0, 50])).toBe(true);
  });
  it('does not make everything small for a broad ground or one stray thing', () => {
    const town = [-6, -3, 0, 3, 6].map((x) => thing([x, 0.5, 0]));
    const alone = openingView(sceneOf(...town), PAGE, LAPTOP);
    expect(alone).not.toBeNull();
    expect(openingView(sceneOf(...town, thing([0, 0, 0], [500, 0.1, 500])), PAGE, LAPTOP)).toEqual(alone);
    expect(openingView(sceneOf(...town, thing([0, 300, -400])), PAGE, LAPTOP)).toEqual(alone);
  });
  it('goes back for something put a little way off, however many things are close together', () => {
    const legs = [[-1.1, 0.22, 0.6], [1.1, 0.22, 0.6], [-1.1, 0.22, -0.6], [1.1, 0.22, -0.6]].map((at) => thing(at as Three, [0.1, 0.45, 0.1]));
    const table = [thing([0, 0.5, 0], [2.4, 0.1, 1.4]), ...legs, thing([0, 0.85, 0], [0.6, 0.6, 0.6])];
    for (const lens of [LAPTOP, PHONE]) expect(whole(openingView(sceneOf(...table, thing([14, 3, -4])), PAGE, lens)!, lens, [14, 3, -4])).toBe(true);
  });
  it('measures where things are put, not where a movement or a fall has taken them', () => {
    const still = openingView(sceneOf(thing([0, 0, 0]), thing([9, 0, 0])), PAGE, LAPTOP);
    expect(still).not.toBeNull();
    expect(openingView(sceneOf(thing([0, 0, 0]), thing([9, 0, 0], [1, 1, 1], { moved: [0, -90, 0] })), PAGE, LAPTOP)).toEqual(still);
    expect(openingView(sceneOf(thing([0, 0, 0], [1, 1, 1], { moved: [0, -90, 0] })), PAGE, LAPTOP)).toBeNull();
  });
  it('shows a falling thing from where it starts to where it lands', () => {
    const [ball, floor] = [thing([0, 9, 0], [1, 1, 1], { falls: true }), thing([0, -0.05, 0], [10, 0.1, 10])];
    for (const lens of [LAPTOP, PHONE]) {
      const view = openingView(sceneOf(ball, floor), PAGE, lens)!;
      expect(whole(view, lens, [0, 9, 0])).toBe(true);
      expect(whole(view, lens, [0, 0.5, 0]), 'landed').toBe(true);
    }
  });
  it('looks from higher up when a wall is in the way', () => {
    const goods = [-6, -2, 2, 6].map((x) => thing([x, 0.5, -3]));
    const wall = thing([0, 2, 2], [16, 4, 0.2]);
    const view = openingView(sceneOf(...goods, wall), PAGE, LAPTOP)!;
    const slope = (view.position[1] - view.lookAt[1]) / (view.position[2] - view.lookAt[2]);
    expect(slope).toBeCloseTo(1, 2);
  });
  it('stays when going back would show less: inside a room, or into fog', () => {
    const room = [thing([0, 2, 9], [24, 14, 0.2]), thing([0, 9, 0], [24, 0.6, 18.2]), thing([0, 2, -9], [24, 14, 0.2])];
    expect(openingView(sceneOf(...room, thing([0, 0, 0]), thing([1, 0, 0])), PAGE, LAPTOP)).toBeNull();
    const far = sceneOf(thing([0, 0, 0]), thing([1, 0, 0]), thing([30, 0, 0]));
    expect(openingView(far, PAGE, LAPTOP)).not.toBeNull();
    expect(openingView(far, PAGE, { ...LAPTOP, far: 15 })).toBeNull();
  });
  it('stays inside something open at the top, with what stands half in the ground', () => {
    const tower = thing([0, 30, 0], [1, 1, 1], { geometry: new CylinderGeometry(17, 17, 60) });
    const rocks = [-14, -5, 0, 5, 14].map((x) => thing([x, 0, -4], [1.5, 9, 1.5], { clear: true }));
    expect(openingView(sceneOf(tower, thing([0, 0, 0], [60, 0.01, 60]), ...rocks), PAGE, LAPTOP)).toBeNull();
  });
  it('stays in a closed room, even from a place that is right on its wall', () => {
    const walls = [thing([0, 2, 6], [14, 6, 1], { geometry: new PlaneGeometry() }), thing([0, 2, -6], [14, 6, 0.2]), thing([0, 5, 0], [14, 0.2, 12.2]), thing([0, -0.1, 0], [14, 0.2, 12])];
    const guests = [-5, -2, 0, 2, 5].map((x) => thing([x, 1, -3]));
    expect(openingView(sceneOf(...walls, ...guests), PAGE, LAPTOP)).toBeNull();
  });
  it('does not go so far back that nothing can be made out', () => {
    const beads = [-900, -300, 300, 900].map((x) => thing([x, 0, 0], [0.5, 0.5, 0.5]));
    expect(openingView(sceneOf(thing([0, 0, 0]), thing([1, 0, 0]), ...beads), PAGE, { ...LAPTOP, far: 1e5 })).toBeNull();
  });
  it('shows a scene of nothing but dots, like the joints of a skeleton', () => {
    const joints = ([[0, 0, 0], [0, 200, 0], [0, 300, 0], [-100, 250, 0], [100, 250, 0]] as Three[]).map((at) => thing(at));
    const view = openingView(sceneOf(...joints), PAGE, PHONE)!;
    expect(view).not.toBeNull();
    expect(whole(view, PHONE, [0, 300, 0])).toBe(true);
    expect(whole(view, PHONE, [0, 0, 0])).toBe(true);
  });

  it('is not fooled by a sky or a shell around it all', () => {
    const shell = thing([0, 0, 0], [1, 1, 1], { geometry: new SphereGeometry(100) });
    expect(openingView(sceneOf(thing([0, 0, 0]), shell), PAGE, LAPTOP)).toBeNull();
  });
  it('keeps to what the scene does say of its view', () => {
    const wide = sceneOf(thing([-9, 0, 0]), thing([9, 0, 0]));
    expect(openingView(wide, PAGE, LAPTOP, { lookAt: [1, 1, 1] })!.lookAt).toEqual([1, 1, 1]);
    const near = openingView(sceneOf(thing([0, 0, 0]), thing([7, 0, 0])), PAGE, LAPTOP, { furthest: 8 })!;
    expect(new Vector3(...near.position).distanceTo(new Vector3(...near.lookAt))).toBeLessThan(8.01);
  });
});
