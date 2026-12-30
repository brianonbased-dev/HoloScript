/**
 * The visitor's own body, for when they see it from outside: a plain figure in an orange coat. It
 * stands where their feet are, is as tall as they are, and swings its arms and legs as it goes.
 * It is in nobody's way: nothing is felt for in it, and a click goes through it.
 */
import { BufferGeometry, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import type { Pose, Walker } from './walker';

const COAT = '#e8590c';
const DARK = '#343a46';
const PLAIN = '#d9d3c7';
/** How fast arms and legs swing, for each metre gone. */
const SWING = 4.5;

export class Figure {
  readonly group = new Group();
  private readonly limbs: Group[] = [];
  private readonly body = new Group();
  private readonly made: { dispose(): void }[] = [];
  private gone = 0;
  private last: [number, number] | null = null;
  private leaning = 0;

  constructor() {
    this.group.name = 'visitor';
    const part = (geometry: BufferGeometry, color: string, y: number, in_: Group, x = 0) => {
      const material = new MeshStandardMaterial({ color, roughness: 0.9 });
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, 0);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.raycast = () => undefined;
      this.made.push(geometry, material);
      in_.add(mesh);
    };
    part(new CapsuleGeometry(0.17, 0.34, 6, 16), COAT, 1.12, this.body);
    part(new SphereGeometry(0.13, 20, 16), PLAIN, 1.57, this.body);
    // Turned at the hip or the shoulder, so each hangs from the top of its own group.
    for (const [x, top, long, thick, color] of [[-0.09, 0.85, 0.65, 0.075, DARK], [0.09, 0.85, 0.65, 0.075, DARK], [-0.24, 1.38, 0.42, 0.05, COAT], [0.24, 1.38, 0.42, 0.05, COAT]] as const) {
      const limb = new Group();
      limb.position.set(x, top, 0);
      part(new CapsuleGeometry(thick, long, 4, 12), color, -(long / 2 + thick), limb);
      this.limbs.push(limb);
      this.body.add(limb);
    }
    this.group.add(this.body);
  }

  /** Stand as they stand. `yaw` is which way they face, in degrees. */
  follow({ feet, pose, flying }: Walker, yaw: number, seconds: number): void {
    const { group, body, limbs } = this;
    group.position.copy(feet);
    group.rotation.y = (yaw * Math.PI) / 180;
    const far = this.last ? Math.hypot(feet.x - this.last[0], feet.z - this.last[1]) : 0;
    this.last = [feet.x, feet.z];
    // Coming out of a door is not a step.
    const going = far > 1e-4 && far < 2;
    if (going) this.gone += far;
    const lean = pose === 'prone' ? -Math.PI / 2 : flying ? (going ? -1 : -0.2) : 0;
    this.leaning += (lean - this.leaning) * Math.min(1, seconds * 10);
    const down = Math.abs(this.leaning) / (Math.PI / 2);
    body.rotation.x = this.leaning;
    body.position.set(0, down * 0.2, down * 0.75);
    body.scale.y = HEIGHT[pose];
    const swing = going && !flying ? Math.sin(this.gone * SWING) * 0.6 : 0;
    const [left, right, armLeft, armRight] = limbs;
    left.rotation.x = armRight.rotation.x = swing;
    right.rotation.x = armLeft.rotation.x = -swing;
    armLeft.rotation.z = flying ? -1.4 : 0;
    armRight.rotation.z = flying ? 1.4 : 0;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const one of this.made) one.dispose();
  }
}
const HEIGHT: Record<Pose, number> = { stand: 1, crouch: 0.65, prone: 1 };
