/**
 * Steam over what boils and flames over what burns: soft round puffs that rise. They are only a look.
 * How much there is of them says nothing.
 */
import { Box3, Color, DataTexture, LinearFilter, Sprite, SpriteMaterial, Vector3, type Group, type Mesh } from 'three';

const PUFFS = 12;
/** No more things than this have puffs at once: each puff is a drawing step of its own. */
const MOST = 16;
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

interface Look {
  /** How long one can be seen, in seconds, and how high it gets in that time, in metres. */
  lasts: number;
  rises: number;
  thick: number;
  /** How wide it is, new and old, next to what it rises from. */
  wide: [number, number];
  /** How much higher than wide each is. */
  tall: number;
  colour: [string, string];
  /** Wind bends it over and it stays as long as it is, where else wind takes it along and it is soon gone. */
  bends?: boolean;
}
export const STEAM: Look = { lasts: 2.2, rises: 0.35, thick: 0.5, wide: [0.7, 1.7], tall: 1, colour: ['#ffffff', '#ffffff'] };
export const FLAME: Look = { lasts: 0.6, rises: 0.08, thick: 1.4, wide: [0.85, 0.2], tall: 2.4, colour: ['#ffd76a', '#f04a08'], bends: true };
const wideOf = ({ min, max }: Box3) => Math.min(Math.sqrt((max.x - min.x) * (max.z - min.z)), 1);
/** How high they stand over a thing. */
export const highOf = (look: Look, box: Box3) => look.rises + wideOf(box);

export class Puffs {
  private time = 0;
  private puffs = new Map<Mesh, Sprite[]>();
  private rims: Mesh[] = [];
  private box = new Box3();
  /** One for each age, shared by all of them. */
  private looks: SpriteMaterial[] = [];

  /** `air` says how the air goes at a place over a thing, in metres a second. */
  constructor(private readonly look: Look, private readonly air: (place: Vector3, over: Mesh) => Vector3) {}

  /** Over these now, and over nothing else. From under the edge of those in `rims`, all round. */
  over(all: Mesh[], group: Group, rims: Mesh[] = []): void {
    this.rims = rims;
    const these = all.slice(0, MOST);
    for (const [mesh, puffs] of this.puffs) {
      if (these.includes(mesh)) continue;
      group.remove(...puffs);
      this.puffs.delete(mesh);
    }
    if (these.length && !this.looks.length) {
      const map = softRound();
      this.looks = Array.from({ length: PUFFS }, () => new SpriteMaterial({ map, transparent: true, depthWrite: false }));
    }
    for (const mesh of these) {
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
    const { lasts, thick, wide, tall, colour, bends } = this.look;
    const [young, old] = colour.map((said) => new Color(said));
    const ages = this.looks.map((look, i) => {
      const age = (this.time / lasts + i / PUFFS) % 1;
      look.opacity = Math.min(1, thick * Math.min(1, age * 6) * (1 - age));
      look.color.copy(young).lerp(old, age);
      return age;
    });
    for (const [mesh, puffs] of this.puffs) {
      const box = this.box.setFromObject(mesh);
      const [middle, size] = [box.getCenter(new Vector3()), box.getSize(new Vector3())];
      const high = highOf(this.look, box);
      const rim = this.rims.includes(mesh);
      const wind = this.air(middle.clone().setY(box.max.y + high / 3), mesh);
      const goes = wind.clone().add(new Vector3(0, high / lasts, 0));
      if (bends) goes.setLength(high / lasts);
      puffs.forEach((puff, i) => {
        // Each time round it leaves from another place on the surface.
        const turn = i * 2.4 + Math.floor(this.time / lasts + i / PUFFS) * 1.7;
        const out = rim ? 0.5 + 0.1 * ages[i] : 0.25 * (1 + ages[i]);
        puff.position.set(middle.x + Math.cos(turn) * out * Math.min(size.x, 1), rim ? box.min.y : box.max.y, middle.z + Math.sin(turn) * out * Math.min(size.z, 1)).addScaledVector(goes, ages[i] * lasts);
        const left = bends ? 1 : Math.exp((-wind.length() * ages[i] * lasts) / high);
        const across = wideOf(box) * (wide[0] + (wide[1] - wide[0]) * ages[i]) * left * (rim ? 0.4 : 1);
        puff.scale.set(across, across * tall, 1);
      });
    }
  }
}
