/**
 * Things have a temperature. What touches evens out, everything goes towards the warmth of the
 * air, and what is said to be of something glows when it is very hot. Read from the words the
 * compiler keeps:
 *
 *   `temperature: 400`   how warm it is when the scene opens, in °C
 *   `stays_at: true`     it keeps that temperature, as a stove does
 *   `wet: true`          it is soaked when the scene opens, or `wet: 30` for that percent of it
 *   `material: "steel"`  how fast heat goes through it, and how much it takes in
 *
 * Each thing drawn has one temperature all through, and so has each part. That is fair for metal,
 * stone, glass and ice. Something thick of wood or foam would really be hot outside long before the
 * middle. Hot air does not rise.
 *
 * What melts stays at the warmth it melts at while it takes heat in. It gets smaller on its foot, and
 * what has melted lies round it, no wider than what it stands on: the rest has run off. A pool cools and
 * glows as the thing did. It does not flow, and what was melted never gets its old shape back.
 *
 * Water boils in the same way: it stays at 100 °C while it takes heat in, and its level falls. Steam is
 * drawn over it. Below that it dries up, by how damp the air is (damp.ts), and so does a pool of water. That
 * cools it. On what is cold enough the air leaves dew: its heat counts, and the water of it does not.
 *
 * What is wet dries (damp.ts). Wood, paper and cloth have the water inside, and it comes out slowly: they get
 * darker. On all else it is a film, which shines and is soon gone. Wood does not burn while it is soaked.
 *
 * Wood gets black from 250 °C and burns from 350 °C: some goes from every side, it keeps itself hot, and
 * its flames heat what stands in them. Its side has a warmth of its own, apart from its middle: so it
 * catches in a minute, and one thick log that is cold inside goes out unless others beside it burn too.
 *
 * What is hot, and still more what burns, also warms what is near and does not touch it. Nothing gives shade.
 *
 * Fruit rots and dries out by itself, each in its own time (rot.ts). It gets smaller as water leaves it.
 *
 * Blown air (wind.ts) takes more heat to a side and from it than still air does. It neither feeds a fire nor
 * puts it out, for how much air a fire gets is not worked out.
 */
import { Box3, Color, CylinderGeometry, Group, Mesh, Quaternion, Vector3, type Material, type MeshPhysicalMaterial, type Object3D } from 'three';
import { dampOn, driesWith, leavesAt, WALLS, type Drinks, heldAt } from './damp';
import { DEW, lidOver, type Lid } from './lid';
import { gasNear, passRot, type Fruit } from './neighbours';
import { beginsAt, bruise, foldedAt, MOST_EATEN, nameOf, ownOf, rotOn, showsRot, soundOf, waitsCut, type Rots, type Rotting } from './rot';
import { FLAME, highOf, Puffs, STEAM } from './steam';
import { Beetles } from './beetles';
import { bearsAt } from './breaks';
import { Threads, threadLook } from './threads';
import { wears, wornOf } from './worn';
import { airAt, blownOn, windsIn, type Wind } from './wind';
import { OBB } from 'three/examples/jsm/math/OBB.js';
import { drawnBodies, placed, unseenGround, volumeOf } from './sceneBodies';

/**
 * The air of a scene, and how many times faster than in real life heat goes in it. `humidity` is in percent;
 * without it nothing dries and nothing gets dew. `asked` when the scene itself says how damp it is.
 */
export interface Air {
  temperature: number;
  clock: number;
  humidity?: number;
  asked?: boolean;
}
interface Turns {
  at: number;
  takes: number;
}
export interface Warmth {
  /** In °C. Null when the scene does not say. */
  temperature: number | null;
  stays: boolean;
  /** Watts through a metre of it, for each degree. */
  conductivity: number;
  /** Joules that warm a cubic metre of it by a degree. */
  holds: number;
  /** Said to be of something, so it glows as that does. A flame has a colour of its own, and keeps it. */
  glows: boolean;
  /** How hard it is to press in, in pascals, and kilos a cubic metre: a ball touches with more where it gives. */
  stiff: number;
  weighs: number;
  /** At how many °C it melts, the joules that melt a kilo, and what a cubic metre weighs before and after. */
  melts?: Turns & { density: number; solid: number; boils?: Turns & { holds: number } };
  /** For a liquid: the same, of its boiling. */
  boils?: Turns & { solid: number };
  /** From how many °C it burns, the metres that go from every side in a second, and the watts a square metre then sends out. */
  burns?: Burns & { sends: number };
  rots?: Rots & { weighs: number };
  /** How wet it begins, 0 to 1, where it is said, and how it takes water up. */
  soaked?: number;
  drinks?: Drinks & { weighs: number };
  /** The middle of what is first cut out of it, from its own middle. */
  cut?: number[];
}
interface Burns {
  at: number;
  eats: number;
  gives: number;
}

/** As the compiler sends it, from its table of materials. */
type Said = Partial<typeof PLAIN> & { burns?: Partial<Burns>; rots?: Rots; drinks?: Drinks; boils?: Partial<Turns>; melts?: Partial<Turns & typeof PLAIN> & { boils?: Partial<Turns> } };
const isTurn = (one?: Partial<Turns>) => !!one && Number.isFinite(one.at) && Number.isFinite(one.takes) && one.takes! > 0;

/** What says nothing of what it is made of takes heat as a plastic does. */
const PLAIN = { conductivity: 0.2, specificHeat: 1500, density: 1050, youngsModulus: 2e9 };
const ROOM = 20;
const ORDINARY = 50;
const COLDEST = -273.15;
/** How often heat is moved on, in seconds. The eye does not see it go faster. */
const EVERY = 0.1;
/** Kilograms of water that stay on a square metre of what takes none up: a tenth of a millimetre. A guess. */
const FILM = 0.1;
/** Closer than this they touch, in metres. */
const TOUCH = 0.005;
/** Between two dry things that touch there is still some air: watts a square metre, for each degree. */
const JOINT = 2000;
/** What lies between a ball and what it is on carries heat so well: air, or water where one of them is wet. Textbook figures. */
const [AIR, WATER] = [0.026, 0.6];
/** Still air takes this much from a warm side: watts a square metre, for each degree. */
const STILL_AIR = 5;
/**
 * What blown air takes besides, for each root of its speed over the size of the thing. The rule of Ranz and
 * Marshall for a ball, 0.6 √Re ∛Pr, with air at 20 °C.
 */
const BLOWN = 3.4;
/** What any warm side sends out as light, seen or not: 0.9 of the most there can be. */
const SENDS = 0.9 * 5.67e-8;
/** A flat shape is taken to be this thick, in metres. */
const THIN = 0.01;
/** Below this nothing can be seen to glow, in °C. */
const DARK = 500;
/** How deep a liquid lies on something flat, in metres: water, and melted metal much the same. */
const DEEP = 0.003;
/** How hot a flame is, and what it gives a side that is in it: watts a square metre, for each degree. A guess. */
const FIRE = 800;
const IN_FIRE = 50;
/** Watts that its own flames give back to a square metre of what burns. A guess: small wood has to stay alight. */
const FEEDS = 12_000;
/** Of the heat of a fire this much goes out as light. Measured: 0.17 to 0.32, by what burns. */
const RADIATES = 0.25;
/** How thick the side is that has a warmth of its own, in metres. */
const SKIN = 0.0015;
/** Heat is moved on in steps no longer than this where something can burn or boil, in the scene's seconds. */
const STEP = 10;
/** What sends out less than this does not matter to what is near: watts a square metre. */
const SHINES = 100;
/** Wood begins to get black this far below where it burns. */
const CHARS = 100;
const BLACK = 0.02;
/** Soaked sand sends back half the light that dry sand does. */
const DARKER = 0.5;
/** How rough water is, and less wet than this is not seen. */
const SHINE = 0.08;
const DRY = 0.02;
/** Less steam than this share of it is not seen to leak. */
const LEAKS = 0.02;
/** Less melted than this is not yet drawn: a hundredth of what is left. */
const SEEN = 0.01;

const between = (value: unknown, least: number, most: number, otherwise: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, least), most) : otherwise;

export function airOf(props: Record<string, unknown> = {}): Air {
  return { temperature: between(props.temperature, COLDEST, 5000, ROOM), clock: between(props.clock, 0, 1_000_000, 1), humidity: between(props.humidity, 0, 100, ORDINARY), ...(Number.isFinite(props.humidity) && { asked: true }) };
}

/** How far the skin of a ball that big is from its middle. */
const roundOf = (volume: number) => Math.cbrt((3 * volume) / 4 / Math.PI);
const placeOf = (said: unknown): number[] => (Array.isArray(said) && said.length === 3 && said.every(Number.isFinite) ? said : [0, 0, 0]);

export function warmthOf(props: Record<string, unknown>): Warmth {
  const made = (props.madeOf ?? {}) as Said;
  const { burns } = made;
  const said = between(props.temperature, COLDEST, 5000, NaN);
  const solid = between(made.density, 1, 30_000, PLAIN.density);
  const [melts, boils] = [made.melts, made.boils].map((turn) => (isTurn(turn) ? (turn as Turns & NonNullable<Said['melts']>) : undefined));
  const liquid = between(melts?.density, 1, 30_000, PLAIN.density);
  return {
    temperature: Number.isNaN(said) ? null : said,
    stays: props.stays_at === true,
    conductivity: between(made.conductivity, 0.001, 5000, PLAIN.conductivity),
    holds: solid * between(made.specificHeat, 1, 20_000, PLAIN.specificHeat),
    glows: !!props.madeOf,
    stiff: between(made.youngsModulus, 1e3, 1e13, PLAIN.youngsModulus),
    weighs: solid,
    // Water is no wetter for being wet, and nor is ice.
    ...(props.wet !== undefined && !made.boils && !made.melts?.boils && { soaked: props.wet === true ? 1 : between(props.wet, 0, 100, 0) / 100 }),
    ...(made.drinks && { drinks: { ...made.drinks, weighs: solid } }),
    ...(melts && {
      melts: {
        at: melts.at, takes: melts.takes, density: liquid, solid,
        ...(isTurn(melts.boils) && { boils: { ...(melts.boils as Turns), holds: liquid * between(melts.specificHeat, 1, 20_000, PLAIN.specificHeat) } }),
      },
    }),
    ...(boils && { boils: { at: boils.at, takes: boils.takes, solid } }),
    ...(made.rots && { rots: { ...made.rots, weighs: solid }, ...(Array.isArray(props.cut) && { cut: placeOf(props.cut[0]?.position) }) }),
    ...(burns && Number.isFinite(burns.at) && burns.eats! > 0 && burns.gives! > 0 && { burns: { ...(burns as Burns), sends: RADIATES * burns.eats! * solid * burns.gives! } }),
  };
}

/** The colour of something that hot, by itself in the dark: dull red, then orange, then nearly white. */
export function glowOf(degrees: number): Color {
  const over = Math.max(0, degrees - DARK);
  const strong = Math.min((over / 400) ** 2, 3);
  return new Color(1, Math.min((over / 1500) ** 1.5, 1), Math.min((Math.max(0, over - DARK) / 3000) ** 1.5, 1)).multiplyScalar(strong);
}

/** The square metres of all its sides, and of what looks up. */
function sidesOf({ geometry, matrixWorld }: Mesh): [number, number] {
  const [at, index] = [geometry.getAttribute('position'), geometry.index];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let [twice, ups, downs] = [0, 0, 0];
  for (let i = 0; i < (index ?? at).count; i += 3) {
    [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(at, index ? index.getX(i + k) : i + k).applyMatrix4(matrixWorld));
    twice += b.sub(a).cross(c.sub(a)).length();
    ups += Math.max(0, b.y);
    downs += Math.max(0, -b.y);
  }
  return [twice / 2, Math.max(ups, downs) / 2];
}

interface Warm extends Warmth {
  mesh: Mesh;
  /** When the first changes it starts again from what the scene says; the second, only its size did. */
  said: string;
  size: string;
  now: number;
  /** Joules that warm all of it by a degree, and the square metres the air can reach. */
  takes: number;
  side: number;
  /** Of those, what looks up. That is where water dries. */
  top: number;
  /** How wet it is, 0 to 1, and the kilograms of water on a square metre of its side when that is 1. */
  water: number;
  most: number;
  /** How wide it is each way, in metres, and the watts a degree that the air takes by going past. */
  sizes: number[];
  blown: number;
  /** How wet its side is next to a pool, 1 to 0. */
  damp: number;
  /** The joules that dried it in this step, and how much of its top is shut in by a lid. */
  dried: number;
  shut: number;
  box: Box3;
  turned: OBB;
  /** The radius of a ball, else 0. */
  ball: number;
  /** Its own light, and what it was given here. */
  own?: Color;
  given?: Color;
  /** How much of it is still solid, 1 to 0, how much of it is drawn, and the joules that melt all of it. */
  left: number;
  drawn: number;
  melting: number;
  /** Of its pool the same: what has not boiled off since that was last drawn, and the joules that boil it. */
  wet: number;
  boiling: number;
  /** Something of it boiled just now. */
  steams: boolean;
  /** The side of what can burn, where it is not as warm as the middle, which `now` is of. */
  skin?: Pick<Warm, 'now' | 'takes'>;
  /** The hottest its side has been, for how black it is. Then its own colour, and what it was given here. */
  hottest: number;
  hue?: Color;
  rough?: number;
  /** How clear the scene has it, where it is fainter because it got thin. */
  clear?: Pick<MeshPhysicalMaterial, 'opacity' | 'transparent'>;
  charred?: Color;
  /** Of what rots: how far that has gone, where in its own numbers it began, and how it shows. */
  rot?: Rotting & { from: Vector3; wide: Vector3; look?: ReturnType<typeof showsRot> };
  /** How much room all of it takes, where an animation can change its size: that makes it no more and no less. */
  whole: number;
  /** Where and how big the scene has it, where it was put here, and what has melted off it. */
  was?: { position: Vector3; scale: Vector3 };
  put?: { position: Vector3; scale: Vector3 };
  pool?: Mesh;
}

/** Only so much of it is left, on the same foot: of what melts smaller alike every way, of a liquid less high, and of what burns as much less from every side. */
function shrink(mesh: Mesh, share: number, foot: Vector3): void {
  const { boils, burns } = (mesh.userData.warmth ?? {}) as Partial<Warmth>;
  if (burns) return peel(mesh, share, foot);
  const at = mesh.getWorldPosition(new Vector3()).sub(foot);
  if (boils) {
    const up = [1, 5, 9].map((i) => Math.abs(mesh.matrixWorld.elements[i]));
    const way = up.indexOf(Math.max(...up));
    at.y *= share;
    mesh.scale.setComponent(way, mesh.scale.getComponent(way) * share);
  } else {
    at.multiplyScalar(Math.cbrt(share));
    mesh.scale.multiplyScalar(Math.cbrt(share));
  }
  mesh.position.copy(mesh.parent!.worldToLocal(at.add(foot)));
  mesh.updateWorldMatrix(false, true);
}
function peel(mesh: Mesh, share: number, foot: Vector3): void {
  const wide = mesh.geometry.boundingBox!.getSize(new Vector3()).multiply(new Vector3().setFromMatrixScale(mesh.matrixWorld)).toArray();
  const after = (off: number) => wide.map((n) => (n > 1e-6 ? Math.max(0, 1 - (2 * off) / n) : 1));
  let [off, most] = [0, Math.min(...wide.filter((n) => n > 1e-6)) / 2];
  for (let i = 0; i < 30; i++) {
    most /= 2;
    if (after(off + most).reduce((all, n) => all * n) > share) off += most;
  }
  mesh.scale.multiply(new Vector3().fromArray(after(off)));
  mesh.updateWorldMatrix(true, false);
  const box = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
  const now = box.getCenter(new Vector3()).setY(box.min.y);
  mesh.position.copy(mesh.parent!.worldToLocal(mesh.getWorldPosition(new Vector3()).sub(now).add(foot)));
  mesh.updateWorldMatrix(false, true);
}
/** Water that boils, the lid on it, how much of the way round that is on the rim, and how much of the last steam got out. */
interface Lidded {
  water: Warm;
  lid: Warm;
  closed: number;
  on: Mesh;
  rim: number;
  out: number;
}
const outside = (one: Warm) => (one.skin ?? one) as Warm;
/** More water than the walls of wood hold stands free in it, and that has to boil off before it burns. */
const isSoaked = ({ drinks, water }: Warm) => !!drinks && water * drinks.most > WALLS;
const isBurning = (one: Warm) => !!one.burns && one.left > 0 && !isSoaked(one) && outside(one).now >= one.burns.at;
const poseOf = ({ position, scale }: Object3D) => ({ position: position.clone(), scale: scale.clone() });
/** What a thing itself does when it is hot enough: it melts, or as a liquid it boils. */
const turnOf = ({ melts, boils }: Warmth) => melts ?? boils;
const isTurning = (one: Warm) => !one.stays && one.left > 0 && one.now >= (turnOf(one)?.at ?? Infinity);
/** Water, or the water that ice has left, or ice that melts. */
const isPool = ({ melts, left, wet }: Warm) => !!melts?.boils && !left && wet > 0;
const isWet = (one: Warm) => (!!one.boils && one.left > 0) || isPool(one) || (!!one.melts?.boils && isTurning(one));
/** What it melted into does. */
const isPoolBoiling = ({ melts, left, wet, now, stays }: Warm) => !stays && !left && wet > 0 && now >= (melts?.boils?.at ?? Infinity);
/** The joules it can still take in without getting warmer. */
const takesIn = (one: Warm) => (isTurning(one) ? one.left * one.melting : isPoolBoiling(one) ? one.wet * one.boiling : 0);

function touching(a: Warm, b: Warm): boolean {
  if (!a.box.intersectsBox(b.box)) return false;
  if (a.ball && b.ball) return a.turned.center.distanceTo(b.turned.center) <= a.ball + b.ball + TOUCH;
  const [one, other] = a.ball ? [a, b] : [b, a];
  if (one.ball) return other.turned.clampPoint(one.turned.center, new Vector3()).distanceTo(one.turned.center) <= one.ball + TOUCH / 2; // the other is that much wider already
  return a.turned.intersectsOBB(b.turned);
}

/** A box is TOUCH wider than what is in it, so as to find what touches. This is how long that is itself, or how long two lie on each other. */
const own = (long: number) => Math.max(long - TOUCH, 0);

/** How many watts go from one to the other for each degree between them, where they touch with `most` square metres at most. */
function passes(a: Warm, b: Warm, most = Infinity): number {
  const over = a.box.clone().intersect(b.box).getSize(new Vector3()).toArray();
  const way = over.indexOf(Math.min(...over));
  const wide = Math.min(most, own(over[(way + 1) % 3]) * own(over[(way + 2) % 3]));
  // From its middle to its side. What stays at a warmth has it at its side too, and a liquid stirs itself.
  const deep = [a, b].map(({ box, conductivity, stays, boils }) => (stays || boils ? 0 : own(box.getSize(new Vector3()).getComponent(way)) / 2 / conductivity));
  const flat = wide / (deep[0] + 1 / JOINT + deep[1]);
  const round = 1 / [a, b].reduce((sum, { ball }) => sum + (ball && 1 / ball), 0);
  if (round === Infinity) return flat;
  // Water wets as much of a ball as is in it.
  const sunk = a.boils || b.boils ? (2 * Math.PI * round * own(over[1])) / (deep[0] + 1 / JOINT + deep[1]) : 0;
  return Math.max(sunk, Math.min(flat, passesRound(a, b, round)));
}

/**
 * A ball rests on one spot, as wide as Hertz has it where the lighter of the two weighs on the other. The rest of its
 * heat goes round that, through what fills the narrow gap. The 0.4 and the 3 are fitted to a ball worked out in 60,000
 * pieces: right within 16 % from copper to rubber, and within 3 % for metals. Between two
 * balls within 13 %, and 27 % for wood.
 */
function passesRound(a: Warm, b: Warm, round: number): number {
  const warms = [a, b].filter(({ stays }) => !stays).reduce((sum, { conductivity }) => sum + 1 / conductivity, 0);
  const weight = 9.81 * Math.min(a.whole * a.weighs, b.whole * b.weighs);
  // Nothing rests on a spot of water.
  const spot = a.boils || b.boils ? 0 : Math.cbrt(0.75 * weight * round * (0.91 / a.stiff + 0.91 / b.stiff));
  const fills = isWet(a) || isWet(b) ? WATER : AIR;
  const thin = fills * (1 / JOINT / round + 0.4 * warms);
  // The gap goes on to the side of the smaller ball.
  const far = Math.min(...[a, b].map(({ ball }) => ball || Infinity)) / round;
  const beside = 2 * Math.PI * fills * round * ((1 + thin) * Math.log(1 + far / thin) - 1);
  return beside + (warms && (4 * spot) / warms / (1 + (3 * beside * warms) / round));
}

/** The square metres of it that are in the flames over `fire`: all round what is no wider than they are, and else from below. */
function inFlames({ box: { min, max }, side }: Warm, { box }: Warm): number {
  if (max.y < box.max.y || min.y > box.max.y + highOf(FLAME, box)) return 0;
  const over = own(Math.min(max.x, box.max.x) - Math.max(min.x, box.min.x)) * own(Math.min(max.z, box.max.z) - Math.max(min.z, box.min.z));
  const share = over / (own(max.x - min.x) * own(max.z - min.z) || 1);
  return over + share * share * Math.max(0, side - over);
}

/** As light, what goes out from a square metre at that warmth and does not come back from air at the other. */
const lightFrom = (degrees: number, air: number) => SENDS * ((degrees - COLDEST) ** 4 - (air - COLDEST) ** 4);

/** The square metres of `from` whose light `to` gets: by how wide it looks from there, and never more than from half round it. */
function seenBy(from: Warm, to: Warm): number {
  const looks = to.side / 4;
  const share = looks / (4 * Math.PI * from.turned.center.distanceToSquared(to.turned.center) + looks);
  return Math.min(share * from.side, from.side / 2, to.side / 2);
}

/** The watts that a square metre of it sends out as light. A flame that is said to be of nothing sends none here. */
const sendsOf = (one: Warm, air: Air) => (isBurning(one) ? one.burns!.sends : one.glows ? lightFrom(outside(one).now, air.temperature) : 0);

/** What gets that light, and from how many square metres. All of them together get no more than there is. */
function shinesOn(from: Warm, all: Warm[], touch: { a: Warm; b: Warm }[], air: Air): { from: Warm; to: Warm; area: number }[] {
  if (sendsOf(from, air) < SHINES) return [];
  // What it touches evens out with it, and for metal and ice that is nearly all. Only what burns lights that too.
  const touched = isBurning(from) ? [] : touch.flatMap(({ a, b }) => (a === from ? [b] : b === from ? [a] : []));
  const gets = all.filter((to) => to !== from && !touched.includes(to)).map((to) => ({ from, to, area: seenBy(from, to) }));
  const most = Math.min(1, from.side / gets.reduce((sum, { area }) => sum + area, 1e-12));
  return gets.map((one) => ({ ...one, area: one.area * most }));
}

export class Heat {
  /** What has melted. Goes beside the scene, which is never added to. */
  readonly group = new Group();
  private threads = new Threads();
  private beetles = new Beetles();
  /** What rot will look like on the surfaces here, never shown, so that a phone can make ready for it before it begins. */
  private ahead = new Map<string, Mesh>();
  private asked = new WeakSet<Material>();
  private things = new Map<Mesh, Warm>();
  private spare = 0;
  private winds: Wind[] = [];
  /** Over each water that boils, what closes it in, and for which places of everything that was found. */
  private lids = new Map<Mesh, { places: string; lid?: Lid }>();
  private blows = (place: Vector3, over: Mesh) => airAt(this.winds, place, [...this.things.values()].filter(({ left }) => left), over);
  private steam = new Puffs(STEAM, this.blows);
  private flames = new Puffs(FLAME, this.blows);

  /** Move on by `seconds`, among whatever is drawn under `root` now. */
  update(root: Object3D, seconds: number, air: Air): void {
    for (const mesh of this.things.keys()) this.goAlong(mesh);
    this.steam.rise(seconds);
    this.flames.rise(seconds);
    this.beetles.walk(seconds);
    this.spare += seconds;
    if (this.spare < EVERY && this.things.size) return;
    const time = this.spare * air.clock;
    this.spare = 0;
    // Where nobody says a warmth, how damp it is or what is wet, all of this rests: ice in a picture is to stay.
    let any = !!air.asked;
    root.traverse(({ userData }) => (any ||= typeof userData.warmth?.temperature === 'number' || !!userData.warmth?.soaked));
    if (!any) return this.stop();
    const all = this.meet(root, air);
    const lidded = this.lidded(all);
    for (const one of all) Object.assign(one, { steams: false, shut: lidded.find(({ water }) => water === one)?.closed ?? 0 });
    // A lid touches its pot at the rim and nowhere else.
    const rimOf = (a: Warm, b: Warm) => lidded.find(({ lid, on }) => (lid === a && on === b.mesh) || (lid === b && on === a.mesh))?.rim;
    const touch = all.flatMap((a, i) => all.slice(i + 1).filter((b) => touching(a, b)).map((b) => ({ a, b, each: passes(a, b, rimOf(a, b)) })));
    // One step does for what only warms and cools. A side heats and cools too fast for that, and so does what boils water.
    const steps = all.some((one) => one.skin || one.boils || one.water || isPool(one)) ? Math.min(Math.ceil(time / STEP), 100) : 1;
    const shines = all.flatMap((from) => shinesOn(from, all, touch, air));
    const fruit = all.filter(({ rot }) => rot);
    const send = fruit.filter(({ rot }) => rot!.gas) as Fruit[];
    const [side, near] = [touch.filter(({ a, b }) => a.rot && b.rot), fruit.map((one) => gasNear(one as Fruit, send))];
    fruit.forEach(({ rot }, i) => (rot!.near = near[i]));
    for (const { a, b } of side) (passRot(a as Fruit, b as Fruit), passRot(b as Fruit, a as Fruit));
    this.winds = windsIn(root);
    const gusts = this.winds.length ? all.flatMap((to) => blownOn(this.winds, to, all).map((gust) => ({ ...gust, to, blown: BLOWN * Math.sqrt(gust.speed / Math.sqrt(to.side / 6)) * gust.share }))) : [];
    for (const one of all) one.blown = STILL_AIR;
    for (const { to, blown } of gusts) to.blown += blown;
    for (let i = 0; i < steps; i++) {
      for (const one of all) {
        one.dried = 0;
        if (!one.rot) continue;
        rotOn(one.rot, one.rots!, time / steps, one.now, air, 3 / (roundOf(one.whole) * one.rots!.weighs), 2 * roundOf(one.whole), one.water && one.drinks ? { damp: one.damp, water: one.water * one.drinks.most } : undefined);
        if (one.rots!.water) one.left = 1 - (one.rot.dried * one.rots!.weighs) / 1000;
      }
      const before = lidded.map(({ water }) => water.left);
      this.pass(all, touch, shines, time / steps, air);
      for (const { to, wind, blown, kept } of gusts) {
        if (isBurning(to)) continue;
        // It has taken in air of the scene on its way, as much as it has slowed down.
        const now = air.temperature + (this.warmthFrom(wind.from, air.temperature) - air.temperature) * kept;
        this.airs(to, now, blown, blown, time / steps, air);
      }
      lidded.forEach((one, k) => this.dew(one, (before[k] - one.water.left) * one.water.melting - one.water.dried, time / steps));
    }
    this.threads.grow(all, touch, time, (air.humidity ?? 0) / 100, this.group);
    this.beetles.grow(all, time, air.humidity ?? 0, this.group);
    for (const one of all) {
      this.melt(one, root, all);
      this.dryUp(one);
      this.show(one);
      // For its weight (falling.ts), in steps of a fiftieth, and for what it bears (breaks.ts).
      if (one.rot?.eaten) Object.assign(one.mesh.userData, { eaten: Math.round(one.rot.eaten * 50) / 50, bears: bearsAt(one.rot.eaten, one.water * (one.drinks?.most ?? 0) + heldAt(air.humidity ?? 0)), reached: one.rot.reached });
    }
    this.flames.over(all.filter(isBurning).map(({ mesh }) => mesh), this.group);
    const leaks = lidded.filter(({ water, out }) => water.steams && water.left && out > LEAKS).map(({ lid }) => lid.mesh);
    this.steam.over([...all.filter((one) => one.steams && (one.boils ? one.left && !lidded.some(({ water }) => water === one) : one.pool)).map(({ pool, mesh }) => pool ?? mesh), ...leaks], this.group, leaks);
  }

  /** The water that boils under a lid, with that lid. */
  private lidded(all: Warm[]): Lidded[] {
    const waters = all.filter(({ boils, left }) => boils && left);
    if (!waters.length) return [];
    const meshes = all.map(({ mesh }) => mesh);
    // How high water stands says nothing of a lid.
    const places = all.map(({ mesh, size, boils, box: { min } }) => (boils ? [min.x, min.y, min.z].join() : size + mesh.matrixWorld.elements.join())).join();
    return waters.flatMap((water) => {
      let found = this.lids.get(water.mesh);
      if (found?.places !== places) this.lids.set(water.mesh, (found = { places, lid: lidOver(water.mesh, meshes) }));
      const { lid } = found;
      const its = lid && all.find(({ mesh }) => mesh === lid.mesh);
      return its ? [{ ...lid!, water, lid: its, out: 0 }] : [];
    });
  }

  /** Of the steam that `joules` made, as much turns back to water on the lid as heats the lid to where the steam is. */
  private dew(one: Lidded, joules: number, time: number): void {
    const { water, lid, closed } = one;
    const cold = outside(lid);
    const under = water.box.max.clone().sub(water.box.min);
    const each = (own(under.x) * own(under.z)) / (1 / DEW + (lid.skin ? 0 : own(lid.box.max.y - lid.box.min.y)) / 2 / lid.conductivity);
    const most = Math.max(0, water.boils!.at - cold.now) * (lid.stays ? each * time : cold.takes * (1 - Math.exp((-each * time) / cold.takes)));
    const back = Math.max(0, Math.min(joules * closed, most));
    this.warm(cold, back);
    water.left += back / water.melting;
    one.out = joules > 0 ? 1 - back / joules : 0;
  }

  /** How warm the air is that blows out of it: as it is, or as its first part that says a warmth. */
  private warmthFrom(from: Object3D, air: number): number {
    let said: number | undefined;
    from.traverse((one) => {
      const its = this.things.get(one as Mesh);
      if (its && its.temperature !== null) said ??= outside(its).now;
    });
    return said ?? air;
  }

  /** `time` of the scene's seconds, in which nothing moves. */
  private pass(all: Warm[], touch: { a: Warm; b: Warm; each: number }[], shines: { from: Warm; to: Warm; area: number }[], time: number, air: Air): void {
    for (const { a, b, each } of touch) this.even(a, b, each * time);
    // In watts. It counts below as warmer air does, so that a last thin splinter does not get hotter than the fire.
    const lit = new Map<Warm, number>();
    for (const { from, to, area } of shines) lit.set(to, (lit.get(to) ?? 0) + Math.max(0, sendsOf(from, air)) * area);
    const fires = all.filter(isBurning);
    for (const fire of fires) for (const one of all) if (one !== fire) this.even(outside(one), { now: FIRE, stays: true } as Warm, IN_FIRE * inFlames(one, fire) * time);
    for (const one of all) {
      const out = outside(one);
      const kelvin = [out.now, air.temperature].map((degrees) => degrees - COLDEST);
      const light = SENDS * (kelvin[0] ** 2 + kelvin[1] ** 2) * (kelvin[0] + kelvin[1]);
      // Its own flames, and the light of what is near, make it as if the air were warmer.
      const burning = isBurning(one);
      if (burning) this.burn(one, time);
      const own = one.side ? ((burning ? FEEDS : 0) + (lit.get(one) ?? 0) / one.side) / (STILL_AIR + light) : 0;
      this.airs(one, air.temperature + own, STILL_AIR + light, STILL_AIR, time, air);
      if (one.skin && one.left) this.even(out, one, ((2 * one.conductivity * one.side) / one.whole / one.left) * one.side * time);
    }
  }

  /** Air that warm takes `each` watts a degree from a square metre of it, `carries` of them by going past, which dries it too. */
  private airs(one: Warm, warmth: number, each: number, carries: number, time: number, air: Air): void {
    const out = outside(one);
    const all = each * one.side;
    const water = !!one.boils || isPool(one);
    const damp = (!one.stays || !!one.water) && dampOn(out.now, isWet(one) || !!one.water, carries, air);
    if (!damp) return this.even(out, { now: warmth, stays: true } as Warm, all * time);
    if (one.water) one.damp = one.drinks ? leavesAt(out.now, one.water * one.drinks.most, one, one.drinks, air) : 1;
    const dries = damp.each * (water ? one.top * (1 - one.shut) : one.side * (one.water ? one.damp : 1));
    // Both at once: as one air between the two, so that a thin film gets no colder than it would.
    const [both, before, stuck] = [all + dries, out.now, takesIn(out)];
    const goal = (all * warmth + dries * damp.now) / both;
    this.even(out, { now: goal, stays: true } as Warm, both * time);
    const much = (both * time) / out.takes;
    const mean = one.stays || (stuck && goal > before) ? before : goal + ((before - goal) * (1 - Math.exp(-much))) / (much || 1);
    const joules = dries * time * (mean - damp.now);
    if (water && joules > 0) this.dry(one, joules);
    if (!one.water || joules <= 0) return;
    const now = one.water - joules / driesWith(Math.min(out.now, 100)) / (one.most * one.side);
    one.water = now < 0.001 ? 0 : now;
  }

  /** So many joules have dried some of it. */
  private dry(one: Warm, joules: number): void {
    const turn = one.boils ?? one.melts!.boils!;
    // A kilo takes a little more to dry when it is cooler.
    const share = turn.takes / driesWith(Math.min(one.now, 100));
    const least = (left: number) => (left < 1e-6 ? 0 : left);
    if (one.boils) {
      one.dried += Math.min(joules * share, one.left * one.melting);
      one.left = least(one.left - (joules * share) / one.melting);
    } else one.wet = least(one.wet - (joules * share) / one.boiling);
  }

  /** How warm it is now, in °C: in the middle, for what can burn. */
  of(mesh: Object3D): number | undefined {
    return this.things.get(mesh as Mesh)?.now;
  }

  /** How warm its side is. */
  side(mesh: Object3D): number | undefined {
    const one = this.things.get(mesh as Mesh);
    return one && outside(one).now;
  }

  /** How much water is in it or on it, next to the most it can have, 1 to 0. */
  wet(mesh: Object3D): number | undefined {
    return this.things.get(mesh as Mesh)?.water;
  }

  /** How much of it has not melted, 1 to 0. */
  left(mesh: Object3D): number | undefined {
    return this.things.get(mesh as Mesh)?.left;
  }

  /** The share of its weight that rot has eaten, where it goes through. */
  eaten(mesh: Object3D): number | undefined {
    return this.things.get(mesh as Mesh)?.rot?.eaten;
  }

  /** How many beetles have come out of it. */
  cameOut(mesh: Object3D): number | undefined {
    return this.beetles.cameOut(mesh as Mesh);
  }

  /** How far the threads of a fungus have got on it, in metres. */
  threadsOn(mesh: Object3D): number | undefined {
    return this.threads.far(mesh as Mesh);
  }

  /** How much of it is not rotten, 1 to 0. */
  sound(mesh: Object3D): number | undefined {
    const one = this.things.get(mesh as Mesh);
    return one && (one.rot ? soundOf(roundOf(one.whole), one.rot.spot) : 1);
  }

  /** Something hit it, that way of it and that hard (falling.ts). */
  hit({ mesh, way, joules }: { mesh: Mesh; way: Vector3; joules: number }): void {
    const one = this.things.get(mesh);
    if (!one?.rot) return;
    const its = way.clone().applyQuaternion(mesh.getWorldQuaternion(new Quaternion()).invert());
    bruise(one.rot, one.rots!, beginsAt(mesh, its), joules, roundOf(one.whole));
  }

  /** How firm it is next to when it was fresh, 1 to 0: by its glue, and where it is rotten that is cut as well. */
  firm(mesh: Object3D): number | undefined {
    const [rot, sound] = [this.things.get(mesh as Mesh)?.rot, this.sound(mesh)];
    return sound && (rot?.glue ?? 1) * sound;
  }

  /** Everything looks as the scene has it. */
  stop(): void {
    for (const one of this.things.values()) this.letGo(one);
    this.things.clear();
    this.winds = [];
    this.lids.clear();
    this.steam.over([], this.group);
    this.flames.over([], this.group);
    this.threads.stop();
    this.beetles.stop();
    for (const { material } of this.ahead.values()) (material as Material).dispose();
    this.ahead.clear();
    this.asked = new WeakSet();
  }

  /** What leaves one comes to the other, however long the step is, and they never pass each other. */
  private even(a: Warm, b: Warm, each: number): void {
    const [cold, hot] = a.now < b.now ? [a, b] : [b, a];
    const most = takesIn(cold);
    // What is melting or boiling gets no warmer, however much comes in.
    const both = (cold.stays || most ? 0 : 1 / cold.takes) + (hot.stays ? 0 : 1 / hot.takes);
    const goes = (hot.now - cold.now) * (both ? (1 - Math.exp(-each * both)) / both : each);
    this.warm(cold, most ? Math.min(goes, most) : goes);
    this.warm(hot, most ? -Math.min(goes, most) : -goes);
  }

  private warm(one: Warm, joules: number): void {
    if (one.stays) return;
    one.now += joules / one.takes;
    if (isPoolBoiling(one)) {
      const { at } = one.melts!.boils!;
      const dry = one.wet - ((one.now - at) * one.takes) / one.boiling;
      Object.assign(one, { steams: one.steams || one.now > at, wet: dry < 1e-6 ? 0 : dry, now: at });
    }
    // It gets no warmer than it melts at: what is over melts it.
    const turn = turnOf(one);
    if (turn && isTurning(one)) {
      one.steams ||= !!one.boils && one.now > turn.at;
      [one.left, one.now] = [one.left - ((one.now - turn.at) * one.takes) / one.melting, turn.at];
    }
    if (one.left >= 1e-6 || !one.left) return;
    // And what is over once all of it has melted warms the pool. Steam takes it along.
    if (!one.boils) one.now -= (one.left * one.melting) / one.takes;
    one.left = 0;
  }

  private burn(one: Warm, time: number): void {
    if (one.stays) return;
    one.left -= (one.burns!.eats * one.side * time) / one.whole;
    if (one.left < 1e-6) one.left = 0;
  }

  /** Draw its pool as much smaller as has boiled off, alike every way. */
  private dryUp(one: Warm): void {
    const { pool, wet } = one;
    if (!pool || 1 - wet < SEEN) return;
    if (!wet) return this.wipe(one);
    const foot = pool.position.y - pool.scale.y / 2;
    pool.scale.multiplyScalar(Math.cbrt(wet));
    pool.position.y = foot + pool.scale.y / 2;
    pool.updateWorldMatrix(true, false);
    Object.assign(one, { wet: 1, takes: one.takes * wet, boiling: one.boiling * wet });
  }

  private wipe(one: Warm): void {
    if (!one.pool) return;
    this.group.remove(one.pool);
    one.pool.geometry.dispose();
    (one.pool.material as MeshPhysicalMaterial).dispose();
    delete one.pool;
  }

  /** Draw it as much smaller as it has become, on the same foot, and what has melted round that. */
  private melt(one: Warm, root: Object3D, all: Warm[]): void {
    const { mesh, melts, left, drawn, box } = one;
    if (left === drawn || (left && drawn - left < SEEN * drawn)) return;
    const foot = box.getCenter(new Vector3()).setY(box.min.y + TOUCH / 2);
    one.was ??= poseOf(mesh);
    if (left) shrink(mesh, left / drawn, foot);
    else mesh.visible = false;
    one.put = poseOf(mesh);
    this.goAlong(mesh);
    one.drawn = mesh.userData.left = left;
    if (!melts) return;
    // The room round its foot on whatever holds it up, and all there is on the unseen ground.
    const under = all.filter(({ mesh: other, box: on }) => other !== mesh && on.containsPoint(foot)).map(({ box: { min, max } }) => Math.min(foot.x - min.x, max.x - foot.x, foot.z - min.z, max.z - foot.z));
    const ground = under.length ? null : unseenGround(drawnBodies(root).map((body) => ({ box: placed(body), falls: body.falls })));
    const room = ground !== null && Math.abs(ground - foot.y) < TOUCH ? Infinity : Math.max(0, ...under);
    const wide = Math.min(room, Math.sqrt(((one.melting / melts.takes / melts.density) * (1 - left)) / (Math.PI * DEEP)));
    if (!wide) return;
    if (!one.pool) {
      const surface = (mesh.material as MeshPhysicalMaterial).clone();
      Object.assign(surface, { visible: true, roughness: 0.05 }, !surface.metalness && { transparent: true, opacity: 0.25, transmission: 0 });
      this.group.add((one.pool = new Mesh(new CylinderGeometry(1, 1, 1, 32), surface)));
    }
    one.pool.position.copy(foot).y += DEEP / 2;
    one.pool.scale.set(wide, DEEP, wide);
    one.pool.updateWorldMatrix(true, false);
  }

  /** An animation says where it is and how big all of it would be. What has melted stays melted. */
  private goAlong(mesh: Mesh): void {
    if (!mesh.userData.rest) return;
    // The animation itself tells of it from now on (playing.ts), so that no picture is drawn in between.
    mesh.userData.wasMoved = () => this.goAlong(mesh);
    const { put, was, drawn } = this.things.get(mesh) ?? {};
    if (!put || !was || (put.position.equals(mesh.position) && put.scale.equals(mesh.scale))) return;
    for (const key of ['position', 'scale'] as const) mesh[key].copy(mesh[key].equals(put[key]) ? was[key] : was[key].copy(mesh[key]));
    mesh.updateWorldMatrix(true, false);
    const box = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
    if (drawn) shrink(mesh, drawn, box.getCenter(new Vector3()).setY(box.min.y));
    Object.assign(this.things.get(mesh)!, { put: poseOf(mesh) });
  }

  /** It is whole again, where the scene has it. */
  private letGo(one: Warm): void {
    this.dim(one);
    this.clean(one);
    this.fresh(one);
    if (one.clear) {
      Object.assign(one.mesh.material, one.clear, { needsUpdate: true });
      delete (one.mesh.material as MeshPhysicalMaterial).userData.glows;
      one.clear = undefined;
    }
    if (!one.was) return;
    // What the scene has changed since stays as it is.
    for (const key of ['position', 'scale'] as const) if (one.mesh[key].equals(one.put![key])) one.mesh[key].copy(one.was[key]);
    one.mesh.visible = true;
    delete one.mesh.userData.left;
    one.mesh.updateWorldMatrix(true, true);
    this.wipe(one);
  }

  private meet(root: Object3D, air: Air): Warm[] {
    const all: Warm[] = [];
    root.updateWorldMatrix(true, true);
    // What a thing without a shape of its own says is so for each of its parts.
    const look = (one: Object3D, whole?: Warmth) => {
      const melted = this.things.get(one as Mesh)?.left === 0;
      if (!one.visible && !melted) return;
      const own = one.userData.warmth as Warmth | undefined;
      const mesh = one as Mesh;
      if (own && !mesh.isMesh) whole = { ...own, temperature: own.temperature ?? whole?.temperature ?? null, stays: own.stays || !!whole?.stays, soaked: own.soaked ?? whole?.soaked };
      if (own && mesh.isMesh && mesh.geometry?.getAttribute('position')) all.push(this.take(mesh, whole ? { ...own, ...(own.temperature === null && { temperature: whole.temperature, stays: own.stays || whole.stays }), soaked: own.soaked ?? whole.soaked } : own, air));
      for (const child of one.children) look(child, whole);
    };
    look(root);
    const here = new Set(all.map(({ mesh }) => mesh));
    for (const [mesh, one] of this.things) if (!here.has(mesh)) (this.letGo(one), this.things.delete(mesh));
    // What has melted and run off is no longer there to warm, and what is drawn at no size not yet.
    return all.filter(({ left, pool, side }) => (left ? side : pool));
  }

  /** Fresh, with what this one has of its own. The second of a name is another than the first. */
  private whole(mesh: Mesh, { rots, cut }: Warmth): Warm['rot'] {
    const name = nameOf(mesh);
    const nth = [...this.things.keys()].filter((other) => other !== mesh && nameOf(other) === name).length;
    const own = ownOf(nth ? `${name} ${nth + 1}` : name, rots!);
    // A cut lets mould in through the skin. What has none is as open without it.
    const opened = cut && !rots!.bare;
    return { ...own, ...(opened && rots!.catches && { waits: waitsCut(own, rots!) }), waited: opened && !rots!.catches ? 1 : 0, spot: 0, dried: 0, glue: 1, ...(cut && own.browns && { brown: 0 }), from: beginsAt(mesh, own.way, cut), wide: mesh.getWorldScale(new Vector3()) };
  }

  /** As it was, or anew when the scene changed what it is. */
  private take(mesh: Mesh, warmth: Warmth, air: Air): Warm {
    const { rest } = mesh.userData; // an animation can move it from there
    const said = Object.values({ ...warmth, melts: warmth.melts?.at, boils: warmth.boils?.at, burns: warmth.burns?.at, rots: !!warmth.rots, rest: JSON.stringify(rest) }).join();
    let one = this.things.get(mesh);
    // The scene says something else of it, or has it elsewhere: it is whole again.
    if (one?.put && (one.said !== said || !one.put.position.equals(mesh.position) || !one.put.scale.equals(mesh.scale))) {
      this.letGo(one);
      one = { ...one, left: 1, drawn: 1, was: undefined, put: undefined, pool: undefined, clear: undefined, size: '' };
    }
    if (one && one.said !== said) (this.clean(one), this.fresh(one));
    const shape = one?.left === 0 && one.pool ? one.pool : mesh;
    const { geometry, matrixWorld } = shape;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!.clone().applyMatrix4(matrixWorld).expandByScalar(TOUCH / 2);
    const turned = new OBB().fromBox3(geometry.boundingBox!).applyMatrix4(matrixWorld);
    turned.halfSize.addScalar(TOUCH / 2);
    const size = [geometry.uuid, ...turned.halfSize.toArray().map((n) => n.toFixed(4))].join();
    if (one?.said !== said || one.size !== size) {
      const now = one?.said === said ? one.now : (warmth.temperature ?? Math.min(air.temperature, turnOf(warmth)?.at ?? Infinity));
      const [side, top] = sidesOf(shape);
      const drawn = one?.said === said ? one.drawn : 1;
      let room = Math.max(volumeOf(shape) || (side / 2) * THIN, 1e-12);
      const [seen, had] = [room / (drawn || 1), one?.said === said ? one.whole : 0];
      const whole = seen > had * (1 + 1e-9) ? seen : had; // more than it is out by from being drawn smaller
      if (rest && drawn) room = whole * drawn;
      const pool = shape !== mesh && warmth.melts?.boils;
      const takes = Math.max(room * (pool ? pool.holds : warmth.holds), 1e-6);
      const boiling = pool ? room * warmth.melts!.density * pool.takes : 0;
      const skins = warmth.burns && !warmth.stays ? Math.min(side * SKIN, room / 2) * warmth.holds : 0;
      const skin = skins ? { now: one?.said === said ? (one.skin?.now ?? now) : now, takes: skins } : undefined;
      const { soaked = 0, drinks } = warmth;
      const sizes = turned.halfSize.toArray().map((half) => 2 * half - TOUCH);
      const most = drinks && side ? (drinks.most * drinks.weighs * room) / side : FILM;
      const turn = turnOf(warmth);
      const before = one?.said === said && one.left < 1 ? one : { left: 1, drawn: 1, melting: room * (turn?.solid ?? 0) * (turn?.takes ?? 0) };
      const radius = geometry.type === 'SphereGeometry' ? turned.halfSize.toArray().map((half) => half - TOUCH / 2) : [0, 1];
      const rot = warmth.rots && (one?.rot ?? this.whole(mesh, warmth));
      one = { ...one, ...warmth, rot, left: before.left, drawn: before.drawn, melting: before.melting, wet: 1, boiling, steams: false, hottest: one?.said === said ? one.hottest : COLDEST, whole, mesh, said, size, now, skin, takes: takes - skins, side, top, dried: 0, shut: 0, water: one?.said === said ? one.water : soaked, most, sizes, blown: STILL_AIR, damp: 1, box, turned, ball: Math.max(...radius) - Math.min(...radius) < 1e-3 ? radius[0] : 0 };
      this.things.set(mesh, one);
      this.warm(one, 0); // said to be warmer than it can be, it has begun to melt
    }
    return Object.assign(one, { box, turned });
  }

  /** The last of some water is seen less and less, as it gets thinner than a puddle is deep. */
  private faint(one: Warm): void {
    if (!one.boils || !one.left || one.left === 1) return;
    const surface = one.mesh.material as MeshPhysicalMaterial;
    const deep = one.box.max.y - one.box.min.y - TOUCH;
    if (!one.clear) {
      one.clear = { opacity: surface.opacity, transparent: surface.transparent };
      Object.assign(surface, { transparent: true, needsUpdate: true });
      surface.userData.glows = true; // drawn by itself too
    }
    surface.opacity = one.clear.opacity * Math.min(1, deep / Math.min(DEEP, deep / one.drawn));
  }

  /** What of that is new since this was last asked. */
  soon(): Group | undefined {
    const fresh: Mesh[] = [];
    const add = (key: string, { geometry }: Mesh, look: () => Material) => {
      if (this.ahead.has(key)) return;
      const mesh = new Mesh(geometry, look());
      this.ahead.set(key, mesh);
      fresh.push(mesh);
    };
    for (const { mesh, rot, rots, whole } of this.things.values()) {
      const surface = mesh.material as MeshPhysicalMaterial;
      if (!rot || rot.look || !surface.color || this.asked.has(surface)) continue;
      this.asked.add(surface);
      const { onBeforeCompile, customProgramCacheKey, type, transparent, side } = surface;
      add([type, customProgramCacheKey.call(surface), transparent, side, !!surface.map, ...Object.keys(mesh.geometry.attributes)].join(), mesh, () => {
        const look = Object.assign(surface.clone(), { onBeforeCompile, customProgramCacheKey });
        showsRot(look, rot, 2 * roundOf(whole));
        return look;
      });
      if (rots!.eats) add('threads', mesh, () => threadLook({}));
    }
    return fresh.length ? new Group().add(...fresh) : undefined;
  }

  /** Its spot and its folds, once there are any. */
  private spoil({ rot, rots, mesh, whole }: Warm): void {
    const surface = mesh.material as MeshPhysicalMaterial;
    const folds = rot ? foldedAt(rot) : 0;
    // It holds its shape until half of its glue is cut.
    const slack = rot ? Math.max(0, 1 - 2 * rot.glue) : 0;
    if (!rot || !surface.color || (!rot.spot && !folds && !slack && !rot.eaten && !rot.bruises && rot.brown === undefined)) return;
    // The scene can give it another surface at any time.
    if (!surface.customProgramCacheKey().startsWith('rot ')) rot.look = showsRot(surface, rot, 2 * roundOf(whole), mesh.geometry.boundingBox!.getSize(new Vector3()).multiply(rot.wide).divideScalar(2), mesh);
    const { told } = rot.look!;
    if (rot.eaten && rot.eaten > 0.05) {
      wears(mesh.geometry, rot.wide);
      told.wornBy.value = Math.min(1, (rot.eaten - 0.05) / 0.5);
    }
    const dry = rots!.water && Math.min(rot.dried / (0.4 * rots!.water), 1);
    // One beside it can have given it another rot since.
    told.rotFrom.value.copy(rot.from).multiply(rot.wide);
    told.rotMould.value = rot.mould;
    told.rotSpot.value = rot.spot;
    told.rotFolds.value = folds;
    told.rotEaten.value = (rot.eaten ?? 0) / MOST_EATEN;
    // Where the fungus came from elsewhere it eats only what it has reached.
    if (rot.reached) told.rotReach.value.set(...rot.reached.from.clone().multiply(rot.wide).toArray(), rot.reached.far);
    told.rotBrown.value = rot.brown ?? -1;
    rot.bruises?.forEach(({ at, wide, brown }, i) => {
      told.rotHurt.value[i].set(at.x * rot.wide.x, at.y * rot.wide.y, at.z * rot.wide.z, wide);
      told.rotHurts.value.setComponent(i, brown);
    });
    told.rotDry.value = dry;
    // One that dried is limp as well, and so is one that went soft.
    told.rotSoft.value = rots!.bare ? 0 : Math.max((1 - soundOf(roundOf(whole), rot.spot)) * (rot.mould ? 1 : 0.6), 0.4 * folds, 0.6 * slack);
    told.rotDown.value.set(0, -1, 0).applyQuaternion(mesh.getWorldQuaternion(new Quaternion()).invert());
  }

  private fresh(one: Warm): void {
    const surface = one.mesh.material as MeshPhysicalMaterial;
    if (one.rot?.look && surface.customProgramCacheKey().startsWith('rot ')) {
      Object.assign(surface, one.rot.look.before, { needsUpdate: true });
      delete surface.userData.glows;
    }
    one.rot = undefined;
    wornOf(one.mesh.geometry).wornBy.value = 0;
    wornOf(one.mesh.geometry).broke?.mend();
    for (const key of ['eaten', 'bears', 'reached']) delete one.mesh.userData[key];
  }

  private show(one: Warm): void {
    this.spoil(one);
    this.faint(one);
    this.glow(one);
    this.blacken(one);
    const [{ emissive, emissiveIntensity }, pool] = [one.mesh.material, one.pool?.material] as MeshPhysicalMaterial[];
    if (pool && emissive) pool.emissive.copy(emissive).multiplyScalar((pool.emissiveIntensity = 1) && emissiveIntensity);
  }

  private glow(one: Warm): void {
    const surface = one.mesh.material as MeshPhysicalMaterial;
    if (!surface.emissive) return;
    if (one.now <= DARK || !one.glows) return this.dim(one);
    // A light it was given by somebody else since is its own from now on.
    if (!one.given?.equals(surface.emissive)) one.own = surface.emissive.clone().multiplyScalar(surface.emissiveIntensity);
    one.given = glowOf(one.now).add(one.own!);
    surface.emissive.copy(one.given);
    surface.emissiveIntensity = 1;
    surface.userData.glows = true; // so it is drawn by itself (drawnTogether.ts)
  }

  /** What was hot enough to char stays black when it has cooled, and what is wet is darker and shines. */
  private blacken(one: Warm): void {
    const { color, userData } = one.mesh.material as MeshPhysicalMaterial;
    one.hottest = Math.max(one.hottest, outside(one).now);
    const black = one.burns ? between((one.hottest - one.burns.at) / CHARS + 1, 0, 1, 0) : 0;
    const surface = one.mesh.material as MeshPhysicalMaterial;
    const wet = one.drinks ? Math.sqrt(one.water && one.damp) : Math.sqrt(one.water);
    if ((!black && wet < DRY) || !color) return this.clean(one);
    if (!one.charred?.equals(color)) [one.hue, one.rough] = [color.clone(), surface.roughness];
    // Light goes round in wet pores, and less comes back. What is smooth has none.
    const rough = one.rough ?? 1;
    surface.roughness = rough + (SHINE - rough) * wet * (one.drinks ? 0.4 : 1) * (rough > SHINE ? 1 : 0);
    color.copy((one.charred = one.hue!.clone().multiplyScalar(1 - DARKER * wet * (one.drinks ? 1 : rough)).lerp(new Color(BLACK, BLACK, BLACK), black * 0.95)));
    userData.glows = true; // drawn by itself too
  }

  private clean(one: Warm): void {
    if (!one.charred) return;
    const surface = one.mesh.material as MeshPhysicalMaterial;
    if (surface.color && one.charred.equals(surface.color)) Object.assign(surface, { roughness: one.rough }).color.copy(one.hue!);
    if (!one.rot?.look) delete surface.userData.glows;
    one.charred = undefined;
  }

  private dim(one: Warm): void {
    if (!one.given) return;
    const surface = one.mesh.material as MeshPhysicalMaterial;
    if (surface.emissive && one.given.equals(surface.emissive)) surface.emissive.copy(one.own!);
    delete surface.userData.glows;
    one.given = undefined;
  }
}
