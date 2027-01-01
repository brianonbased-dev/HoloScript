/**
 * The sky of a scene that is on a planet: a sun that goes round, the light it gives, the colour of the air and the
 * stars. Where the sun is comes from core (ScenePlanet.ts). How it looks is chosen by eye: a real noon is a
 * million times as bright as a real night, and a screen is not, so nights here are dark and can still be walked in.
 */
import {
  AdditiveBlending,
  BackSide,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  Points,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Sphere,
  Vector3,
  type Camera,
  type Light,
  type Object3D,
  type Scene,
} from 'three';
import type { ScenePlanet, Sun } from '@holoscript/core/compiler/scene-render-helpers';

/** Below this the last light of the sun is gone from the sky, in degrees. */
const DARK = 18;
/** How much of red, green and blue one thickness of clear air takes out of sunlight. */
const TAKES = [0.09, 0.15, 0.32];
/** What the stars give, so that a night can be walked in. */
const STARLIGHT = 0.3;
const NOON = 3;
const FROM_SKY = 1.5;
/** Shadows reach this far, in metres, and move on in steps of so many. */
const [WIDEST, PACES] = [20, 5];

const smooth = (from: number, to: number, at: number) => {
  const part = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return part * part * (3 - 2 * part);
};

export interface SkyLook {
  /** Red, green and blue of the light that comes straight from the sun. All nothing when it is down. */
  sun: [number, number, number];
  /** How much light the lit air gives, 0 to 1. */
  sky: number;
  /** How blue or red the air is seen to be: 0 is black space. */
  air: number;
  /** How much of the red of a low sun there is, 0 to 1. */
  low: number;
  /** How well the stars are seen, 0 to 1. */
  stars: number;
}

/** What the sky is like with the sun at that height. */
export function skyLook({ sunlight, air }: ScenePlanet, { height }: Sun): SkyLook {
  // Eyes get used to less light, so half of it does not look half as bright.
  const bright = Math.sqrt(sunlight);
  const thick = Math.min(1, (1 - Math.exp(-3 * air)) / (1 - Math.exp(-3)));
  // A low sun shines through more air: Kasten and Young's count of how much.
  const through = height > 0 ? air / (Math.sin((height * Math.PI) / 180) + 0.50572 * (height + 6.07995) ** -1.6364) : 0;
  const up = Math.min(1, Math.max(0, height / 0.5)); // the disc comes up over the edge
  const day = height >= 0 ? 0.25 + 0.75 * smooth(0, 25, height) : 0.25 * Math.max(0, 1 + height / DARK) ** 3;
  const sky = day * thick * bright;
  return {
    sun: TAKES.map((one) => up * bright * Math.exp(-one * through)) as [number, number, number],
    sky,
    air: thick,
    low: Math.exp(-((height / 7) ** 2)) * thick,
    stars: Math.max(0, 1 - 8 * sky),
  };
}

const DAY = { top: new Color('#2f78c8'), edge: new Color('#cfe4f5') };
const RED = { top: new Color('#4a62a0'), edge: new Color('#f5a56e') };
const NIGHT = { top: new Color('#03050f'), edge: new Color('#0c1531') };
const GROUND = new Color('#6b6b6b');
const MANY = 1400;
/** Whatever else there is, the sky is behind it. */
const BEHIND = -1e6;

const dome = () =>
  new ShaderMaterial({
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: { top: { value: new Color() }, edge: { value: new Color() }, ground: { value: new Color() }, glow: { value: new Color() }, disc: { value: new Color() }, haze: { value: 0 }, towards: { value: new Vector3(0, 1, 0) } },
    vertexShader: 'varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 way; uniform vec3 top, edge, ground, glow, disc, towards; uniform float haze;
      void main() {
        vec3 at = normalize(way);
        float near = dot(at, towards);
        vec3 seen = mix(edge, top, pow(max(at.y, 0.0), 0.5)) + glow * pow(max(near, 0.0), 6.0) * (1.0 - max(at.y, 0.0));
        seen = mix(seen, disc, smoothstep(0.99985, 0.99993, near) + 0.35 * smoothstep(0.996, 0.99985, near) * step(0.0001, glow.r + edge.b));
        gl_FragColor = vec4(mix(seen, ground, smoothstep(0.0, 0.004 + 0.4 * haze, -at.y)), 1.0);
        #include <colorspace_fragment>
      }`,
  });

function stars(): Points {
  // The same ones every time.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [places, bright]: number[][] = [[], []];
  for (let i = 0; i < MANY; i++) {
    const [y, around] = [random() * 2 - 1, random() * 2 * Math.PI];
    const out = Math.sqrt(1 - y * y);
    places.push(out * Math.cos(around), y, out * Math.sin(around));
    bright.push(0.25 + 0.75 * random() ** 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
  geometry.setAttribute('bright', new Float32BufferAttribute(bright, 1));
  return new Points(
    geometry,
    new ShaderMaterial({
      // Not `transparent`: those are drawn last, and the stars would shine through a tree.
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: { seen: { value: 0 } },
      // One that is under the ground is not drawn.
      vertexShader: 'attribute float bright; varying float lit; void main() { lit = bright * step(0.0, (modelMatrix * vec4(position, 0.0)).y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = 1.5 + 2.0 * bright; }',
      fragmentShader: 'varying float lit; uniform float seen; void main() { gl_FragColor = vec4(vec3(lit * seen), 1.0); }',
    })
  );
}

export class PlanetSky {
  readonly group = new Group();
  readonly sun = new DirectionalLight('#ffffff', 0);
  readonly sky = new HemisphereLight('#ffffff', '#8a8478', 0);
  private readonly dome = new Mesh(new SphereGeometry(1, 32, 24), dome());
  private readonly stars = stars();
  /** The page's own lamps, and how bright each was: a scene with a sun is lit by that. */
  private readonly put = new Map<Light, number>();
  private looked = Infinity;
  private readonly round = new Sphere(new Vector3(), 10);

  constructor(private readonly scene: Scene, private readonly root: Object3D | null, private readonly planet: ScenePlanet, shadows: boolean) {
    this.group.name = 'scene-planet';
    for (const [one, order] of [[this.dome, BEHIND], [this.stars, BEHIND + 1]] as const) {
      one.renderOrder = order;
      one.frustumCulled = false;
      one.raycast = () => undefined;
    }
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.03;
    this.group.add(this.dome, this.stars, this.sun, this.sun.target, this.sky);
    scene.add(this.group);
  }

  /** Every picture. `fog` is the colour a scene has written for its fog, and `held` whether it says its own `ambient_light`. */
  show(sun: Sun, camera: Camera, seconds: number, fog?: string, held = false): SkyLook {
    const look = skyLook(this.planet, sun);
    const inRoot = (one: Object3D | null): boolean => !!one && (one === this.root || one === this.group || inRoot(one.parent));
    this.looked += seconds;
    if (this.looked > 1) {
      this.looked = 0;
      this.scene.traverse((one) => {
        if ((one as Light).isLight && !this.put.has(one as Light) && !inRoot(one)) this.put.set(one as Light, (one as Light).intensity);
      });
      this.fit(camera);
    }
    for (const light of this.put.keys()) light.intensity = 0;

    const most = Math.max(...look.sun);
    this.sun.intensity = NOON * most;
    if (most) this.sun.color.setRGB(look.sun[0] / most, look.sun[1] / most, look.sun[2] / most);
    const { center, radius } = this.round;
    this.sun.target.position.copy(center);
    this.sun.position.fromArray(sun.towards).multiplyScalar(radius * 2).add(center);
    this.sky.intensity = held ? 0 : STARLIGHT + FROM_SKY * look.sky;
    this.sky.color.set('#8fa5d8').lerp(new Color('#dbe9ff'), Math.min(1, look.sky * 4)).lerp(new Color('#ffd9b8'), 0.5 * look.low);

    // In a fog the sky is the fog, and it is as dark as the night is.
    this.dome.visible = this.stars.visible = !fog;
    if (fog) {
      const lit = new Color(fog).multiplyScalar(Math.min(1, 0.015 + look.sky));
      this.scene.fog?.color.copy(lit);
      if ((this.scene.background as Color | null)?.isColor) (this.scene.background as Color).copy(lit);
      return look;
    }
    const { uniforms } = this.dome.material as ShaderMaterial;
    for (const part of ['top', 'edge'] as const)
      uniforms[part].value.copy(DAY[part]).lerp(RED[part], look.low).multiplyScalar(look.sky).add(NIGHT[part].clone().multiplyScalar(look.air));
    uniforms.ground.value.copy(GROUND).multiplyScalar(0.6 * Math.min(1, look.sky + 0.6 * most) + 0.004);
    uniforms.glow.value.setRGB(1, 0.42, 0.14).multiplyScalar(0.7 * look.low * Math.min(1, look.sky * 4));
    uniforms.disc.value.setRGB(...look.sun).multiplyScalar(most ? 1.4 / Math.max(most, 0.35) : 0);
    uniforms.haze.value = look.air; // the far edge fades into air, and is sharp without
    uniforms.towards.value.fromArray(sun.towards);
    this.dome.position.copy(camera.getWorldPosition(new Vector3()));
    this.stars.position.copy(this.dome.position);
    // They go round the pole of the sky, which stands as high in the north as the scene is from the equator.
    const lean = (this.planet.latitude * Math.PI) / 180;
    this.stars.quaternion.copy(new Quaternion().setFromAxisAngle(new Vector3(0, Math.sin(lean), -Math.cos(lean)), (-sun.hour / 12) * Math.PI));
    (this.stars.material as ShaderMaterial).uniforms.seen.value = look.stars;
    return look;
  }

  /** The shadows are worked out for all of a small scene, and for what is in front of the visitor in a large one. */
  private fit(camera: Camera): void {
    const { round } = this;
    if (this.root) {
      const box = new Box3().setFromObject(this.root);
      if (!box.isEmpty()) box.getBoundingSphere(round);
    }
    if (round.radius > WIDEST) {
      // In steps, so that a shadow does not swim along with whoever walks.
      const ahead = camera.getWorldDirection(new Vector3()).setY(0).normalize().multiplyScalar(WIDEST / 2);
      round.center.copy(camera.getWorldPosition(new Vector3()).add(ahead).divideScalar(PACES).round().multiplyScalar(PACES));
    }
    round.radius = Math.min(WIDEST, Math.max(2, round.radius));
    const { radius } = round;
    Object.assign(this.sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 4 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  /** Everything as it was. */
  stop(): void {
    for (const [light, was] of this.put) light.intensity = was;
    this.put.clear();
    this.group.removeFromParent();
    for (const one of [this.dome, this.stars]) {
      one.geometry.dispose();
      (one.material as ShaderMaterial).dispose();
    }
    this.sun.dispose();
    this.sky.dispose();
  }
}
