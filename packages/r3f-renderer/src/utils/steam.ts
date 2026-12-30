/**
 * Steam over what boils: soft white puffs that rise, spread and thin out. They are only a look. How
 * much there is of them says nothing, and they warm nothing.
 */
import { Box3, DataTexture, LinearFilter, Sprite, SpriteMaterial, Vector3, type Group, type Mesh } from 'three';

const PUFFS = 12;
/** How long one can be seen, in seconds, and how high it gets in that time, in metres. */
const LASTS = 2.2;
const RISES = 0.35;
const THICK = 0.5;
const SIDE = 32;

/** White, thick in the middle and nothing at the edge. */
function softRound(): DataTexture {
  const dots = new Uint8Array(SIDE * SIDE * 4).fill(255);
  for (let i = 0; i < SIDE * SIDE; i++) {
    const out = Math.hypot((i % SIDE) - SIDE / 2 + 0.5, Math.floor(i / SIDE) - SIDE / 2 + 0.5) / (SIDE / 2);
    dots[i * 4 + 3] = 255 * Math.max(0, 1 - out * out) ** 2;
  }
  const texture = new DataTexture(dots, SIDE, SIDE);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class Steam {
  private time = 0;
  private puffs = new Map<Mesh, Sprite[]>();
  private box = new Box3();
  /** One for each age, shared by all that boils. */
  private looks: SpriteMaterial[] = [];

  /** These boil now, and nothing else does. */
  over(boiling: Mesh[], group: Group): void {
    for (const [mesh, puffs] of this.puffs) {
      if (boiling.includes(mesh)) continue;
      group.remove(...puffs);
      this.puffs.delete(mesh);
    }
    if (boiling.length && !this.looks.length) {
      const map = softRound();
      this.looks = Array.from({ length: PUFFS }, () => new SpriteMaterial({ map, transparent: true, depthWrite: false }));
    }
    for (const mesh of boiling) {
      if (this.puffs.has(mesh)) continue;
      const puffs = this.looks.map((look) => Object.assign(new Sprite(look), { raycast: () => undefined }));
      this.puffs.set(mesh, puffs);
      group.add(...puffs);
    }
    if (!this.puffs.size) {
      this.looks[0]?.map?.dispose();
      this.looks.splice(0).forEach((look) => look.dispose());
    }
    this.rise(0);
  }

  rise(seconds: number): void {
    this.time += seconds;
    const ages = this.looks.map((look, i) => {
      const age = (this.time / LASTS + i / PUFFS) % 1;
      look.opacity = THICK * Math.min(1, age * 6) * (1 - age);
      return age;
    });
    for (const [mesh, puffs] of this.puffs) {
      const { min, max } = this.box.setFromObject(mesh);
      const middle = this.box.getCenter(new Vector3());
      const wide = Math.min(max.x - min.x, max.z - min.z, 1);
      puffs.forEach((puff, i) => {
        // Each time round it leaves from another place on the surface.
        const turn = i * 2.4 + Math.floor(this.time / LASTS + i / PUFFS) * 1.7;
        const out = wide * 0.25 * (1 + ages[i]);
        puff.position.set(middle.x + Math.cos(turn) * out, max.y + ages[i] * (RISES + wide), middle.z + Math.sin(turn) * out);
        puff.scale.setScalar(wide * (0.7 + ages[i]));
      });
    }
  }
}
