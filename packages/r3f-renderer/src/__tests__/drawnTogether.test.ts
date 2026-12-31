/** Things that look the same are drawn in one go, and are otherwise as they were. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferGeometry, DirectionalLight, Float32BufferAttribute, Frustum, Group, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, PerspectiveCamera, Raycaster, Scene, SphereGeometry, Texture, Vector3 } from 'three';
import { DrawnTogether } from '../utils/drawnTogether';

function thing(x: number, looks: object = {}, shape: BufferGeometry = new BoxGeometry(1, 1, 1)) {
  const mesh = new Mesh(shape, new MeshPhysicalMaterial({ color: 'red', ...looks }));
  mesh.position.x = x;
  mesh.userData.body = { solid: true };
  return mesh;
}
function world(...things: Mesh[]) {
  const [scene, root] = [new Scene(), new Group().add(...things)];
  const together = new DrawnTogether(() => root);
  scene.add(root, together.group, new DirectionalLight());
  together.gather();
  return { scene, root, together, drawn: () => together.group.children as InstancedMesh[] };
}
const alone = (mesh: Mesh) => (mesh.material as MeshPhysicalMaterial).visible;
const at = (drawn: InstancedMesh, i: number) => (drawn.getMatrixAt(i, M), new Vector3().setFromMatrixPosition(M).x);
const M = new Matrix4();
const custom = (y = 0) => new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, y, 0, 1, 0, 0, 0, 1, 0], 3));

describe('things drawn together', () => {
  it('are those with the same shape and the same looks, each in its place', () => {
    const [a, b, c, d] = [thing(-2), thing(2), thing(4, { color: 'blue' }), thing(6, {}, new SphereGeometry(1))];
    const { drawn } = world(a, b, c, d);
    expect(drawn()).toHaveLength(1);
    expect([at(drawn()[0], 0), at(drawn()[0], 1)]).toEqual([-2, 2]);
    expect([a, b, c, d].map(alone)).toEqual([false, false, true, true]);
  });
  it('are told by their corners where a shape has no numbers of its own', () => {
    expect(world(thing(0, {}, custom()), thing(1, {}, custom())).drawn()).toHaveLength(1);
    expect(world(thing(0, {}, custom()), thing(1, {}, custom(0.1))).drawn()).toHaveLength(0);
  });
  it('are not the see-through, the inside out, what casts no shadow beside what does, or more than a phone can draw', () => {
    expect(world(thing(0, { transparent: true }), thing(1, { transparent: true })).drawn()).toHaveLength(0);
    const [mirrored, shaded] = [thing(1), thing(1)];
    mirrored.scale.x = -1;
    shaded.castShadow = true;
    expect(world(thing(0), mirrored).drawn()).toHaveLength(0);
    expect(world(thing(0), shaded).drawn()).toHaveLength(0);
    const fine = () => new SphereGeometry(1, 200, 200);
    expect(world(thing(0, {}, fine()), thing(1, {}, fine())).drawn()).toHaveLength(0);
  });
  it('go in as many goes as it takes, and only those in sight are drawn', () => {
    const shape = () => new SphereGeometry(1, 90, 90); // two fit in one go
    const { scene, drawn } = world(...[0, 1, 500, 501].map((x) => thing(x, {}, shape())));
    expect(drawn().map(({ count }) => count)).toEqual([2, 2]);
    const camera = new PerspectiveCamera();
    camera.position.z = 5;
    const seen = () => {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const sight = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      return drawn().map((one) => one.frustumCulled === false || sight.intersectsObject(one));
    };
    expect(seen()).toEqual([true, false]);
    scene.children[0].children[2].position.x = 0;
    expect(seen(), 'one of them came into sight').toEqual([true, true]);
  });
  it('follow what moves, in the same picture', () => {
    const [a, b] = [thing(0), thing(1)];
    const { scene, drawn } = world(a, b);
    b.position.x = 7;
    scene.updateMatrixWorld();
    expect([at(drawn()[0], 0), at(drawn()[0], 1)]).toEqual([0, 7]);
  });
  it('are drawn by themselves again when one begins to look different, or gets another surface', () => {
    for (const change of [(m: Mesh) => ((m.material as MeshPhysicalMaterial).transparent = true), (m: Mesh) => (m.material = new MeshPhysicalMaterial({ color: 'green' }))]) {
      const [a, b] = [thing(0), thing(1)];
      const { scene, drawn } = world(a, b);
      change(b);
      scene.updateMatrixWorld();
      expect(drawn()).toHaveLength(0);
      expect([a, b].map(alone)).toEqual([true, true]);
    }
  });
  it('are still pointed at one by one, and nothing is pointed at twice', () => {
    const { scene } = world(thing(0), thing(3));
    const camera = new PerspectiveCamera();
    camera.position.set(3, 0, 5);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    const ray = new Raycaster();
    ray.setFromCamera({ x: 0, y: 0 } as never, camera);
    const hits = new Set(ray.intersectObject(scene, true).map(({ object }) => object));
    expect([...hits].map(({ position, type }) => [type, position.x])).toEqual([['Mesh', 3]]);
  });
  it('do not have their pictures written out to be told apart', () => {
    const picture = new Texture();
    picture.toJSON = () => {
      throw new Error('all of its dots');
    };
    expect(world(thing(0, { envMap: picture }), thing(1, { envMap: picture })).drawn()).toHaveLength(1);
  });
  it('are left as they were when the scene goes away', () => {
    const [a, b] = [thing(0), thing(1)];
    const { together, drawn } = world(a, b);
    together.clear();
    expect([drawn().length, alone(a), alone(b)]).toEqual([0, true, true]);
  });
});
