/**
 * What is around a scene rather than in it: sky, fog, where you look from, and something for
 * metal and glass to reflect. Reads the nodes the compiler makes and sets them on the page's own
 * three.js scene, putting back what was there when the scene goes away. Fetches nothing.
 */
import {
  createContext,
  createElement,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, Fog, MathUtils, Vector3, type Mesh, type Object3D, type PerspectiveCamera, type Texture } from 'three';
import type { R3FNode } from '@holoscript/core';
import { skyNamed, skyTexture } from '../utils/skies';
import { lookAround, type LookRules } from '../utils/lookAround';
import { mainThings, openingView, showsAll, thingsIn, type Three, type View } from '../utils/openingView';
import { walkAround, type Hands } from '../utils/walkAround';
import { airOf } from '../utils/heat';
import { Being } from '../utils/being';
import { waysIn, type WorldWays } from '../utils/ways';
import { Doorways, comeOut } from '../utils/doors';
import { EYES, Walker } from '../utils/walker';
import { PlanetLife, planetIn } from '../utils/planetLife';
import { PlanetSky } from '../utils/planetSky';
import { LONGEST, SceneBodies, type Walking } from './SceneBodies';
import { anyShadow, findNode } from '../utils/sceneForWindow';

/** What shiny things reflect, or null where nothing gives one (MeshNode on its own). */
export const SurroundingsContext = createContext<Texture | null>(null);

function needsReflections(node: R3FNode): boolean {
  const own = {
    ...node.props,
    ...(node.props?.materialProps as Record<string, unknown> | undefined),
  };
  return (
    Number(own.metalness) >= 0.5 ||
    Number(own.transmission) > 0 ||
    (node.children ?? []).some(needsReflections)
  );
}

function point(value: unknown): [number, number, number] | null {
  return Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))
    ? (value as [number, number, number])
    : null;
}

/**
 * three.js decides whether a surface can catch a shadow when it first draws it. A thing that stays
 * while the scene around it changes has to be told that shadows were switched on or off.
 */
export function remakeSurfaces(scene: Object3D): void {
  scene.traverse((thing) => {
    const { material } = thing as Mesh;
    for (const one of Array.isArray(material) ? material : [material]) if (one) one.needsUpdate = true;
  });
}

/** The sun and the air move first, then what is in them. */
const BEFORE_BODIES = -2;
/** How much is seen at once by somebody standing in the scene, top to bottom, in degrees. */
const WALKING_VIEW = 70;

const PLAIN_WAYS = waysIn({});

interface SceneSurroundingsProps {
  node: R3FNode;
  /** What holds the world this is around. */
  root: RefObject<Object3D | null>;
  /** Is the visitor in this world? A scene can hold several, with doors between them. */
  here?: boolean;
  /** The world they just came from, through a door. A new one each time. */
  arrival?: { from: string } | null;
  /** The hands that walk, kept while a visitor goes from one world to the next. */
  hands: { current: Hands | null };
  onDoor?: (to: string) => void;
  /** May the visitor turn the view by hand? */
  byHand?: boolean;
  /** Do things with `@physics` fall? */
  falls?: boolean;
  /** Is the visitor walking in it? */
  walk?: boolean;
  /** What they may do, and which of it they begin with. */
  ways?: WorldWays;
  /** Who is walking, for whoever tells them how. */
  walking: { current: Walking | null };
  children?: ReactNode;
}

export function SceneSurroundings({
  node,
  root,
  here = true,
  arrival = null,
  hands,
  onDoor,
  byHand = false,
  falls = false,
  walk = false,
  ways = PLAIN_WAYS,
  walking,
  children,
}: SceneSurroundingsProps): ReactElement {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);

  const around = findNode(node, 'Environment')?.props;
  const skyName = around?.preset;
  const sky = skyNamed(skyName);
  const plain =
    typeof skyName === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(skyName) ? skyName : null;
  const reflects = needsReflections(node);
  const texture = useMemo(() => (sky ? skyTexture(sky) : null), [sky]);
  useLayoutEffect(() => () => texture?.dispose(), [texture]);
  // Gold under a night sky would reflect the dark and look black, so it gets a lit room instead.
  const room = reflects && (!sky || sky === 'night');
  const roomTexture = useMemo(() => (room ? skyTexture('studio') : null), [room]);
  useLayoutEffect(() => () => roomTexture?.dispose(), [roomTexture]);

  // An `environment` block's own fog comes after a preset sky's, so the last one wins.
  const fogs = (node.children ?? []).filter((child) => child.type === 'fog');
  const fog = fogs[fogs.length - 1]?.props;
  const fogText = fog ? JSON.stringify([fog.color, fog.near, fog.far]) : '';
  useLayoutEffect(() => {
    if (!here || (!fogText && !sky && !plain)) return undefined;
    const before = { background: scene.background, fog: scene.fog };
    if (fogText) {
      const [color, near, far] = JSON.parse(fogText) as [string, number, number];
      scene.fog = new Fog(color, near, far);
      if (!sky && !plain) scene.background = new Color(color);
    }
    if (plain) scene.background = new Color(plain);
    if (sky) scene.background = texture;
    return () => {
      scene.background = before.background;
      scene.fog = before.fog;
    };
  }, [scene, sky, plain, texture, fogText, here]);

  // A planet goes on turning while other things in the scene are changed.
  const planet = planetIn(node);
  const planetText = planet ? JSON.stringify(planet) : '';
  const life = useMemo(() => (planetText ? new PlanetLife(JSON.parse(planetText)) : null), [planetText]);
  const air = life ? life.air(around) : airOf(around);
  const airNow = useRef(air);
  airNow.current = Object.assign(airNow.current, { humidity: undefined, asked: undefined, none: undefined }, air);
  const planetSky = useRef<PlanetSky | null>(null);
  const casts = anyShadow(node);
  // A sky that the scene names is held, with the light that comes with it. The hours and the warmth go on.
  const sunlit = !!life && here && !skyName;
  useLayoutEffect(() => {
    if (!life || !sunlit) return undefined;
    const mine = (planetSky.current = new PlanetSky(scene, root.current, life.planet, casts));
    return () => {
      mine.stop();
      planetSky.current = null;
    };
  }, [scene, root, life, sunlit, casts]);
  const fogSaid = fog?.color as string | undefined;
  const lightSaid = around?.lit === true;
  useFrame((_state, seconds) => {
    if (!life || !here) return;
    const time = Math.min(seconds, LONGEST);
    life.go(time, airNow.current.clock);
    airNow.current.temperature = life.air(around).temperature;
    planetSky.current?.show(life.sun, camera, time, fogSaid, lightSaid);
  }, BEFORE_BODIES);

  const view = findNode(node, 'Camera')?.props;
  const { min_distance_m, max_distance_m, min_pitch_deg, max_pitch_deg, min_yaw_deg, max_yaw_deg } =
    view ?? {};
  const limits = {
    min_distance_m,
    max_distance_m,
    min_pitch_deg,
    max_pitch_deg,
    min_yaw_deg,
    max_yaw_deg,
  };
  const waysText = JSON.stringify(ways);
  const waysNow = useRef(waysText);
  /** What they have earned here is kept while they are behind a door. */
  const earned = useRef(new Set<string>());
  // What they may do can change while they walk.
  useLayoutEffect(() => {
    if (waysNow.current === waysText) return;
    waysNow.current = waysText;
    walking.current?.being.setWays(ways);
  }, [walking, waysText]); // eslint-disable-line react-hooks/exhaustive-deps -- the text says when they changed
  // A scene that does not say where it is looked at from is looked at from where all of it is seen.
  const size = useThree((state) => state.size);
  const saysWhere = !!point(view?.position);
  const looks = byHand && !walk && here && !saysWhere;
  /** Where the page itself looks from. */
  const pagesOwn = useRef<Three | null>(null);
  const [opening, setOpening] = useState<{ of?: string; view: View } | null>(null);
  useLayoutEffect(() => {
    if (here) pagesOwn.current ??= camera.position.toArray();
    const { isPerspectiveCamera, fov: pagesFov, near, far } = camera as PerspectiveCamera;
    if (!looks || !root.current || !pagesOwn.current || !isPerspectiveCamera || !size.width || !size.height) return;
    const fov = typeof view?.fov === 'number' && view.fov > 0 && view.fov < 180 ? view.fov : pagesFov;
    const lens = { fov, aspect: size.width / size.height, near, far: Math.min(far, Number(fog?.far) > 0 ? Number(fog?.far) : far) };
    const lookAt = point(view?.lookAt);
    const first = { position: pagesOwn.current, lookAt: lookAt ?? ([0, 0, 0] as Three) };
    // A change keeps the view it is seen from, for as long as everything is in it.
    const same = opening?.of === node.id && showsAll(mainThings(thingsIn(root.current), new Vector3(...first.position)), opening!.view, lens);
    if (same) return;
    const found = openingView(root.current, first, lens, { lookAt, furthest: max_distance_m, nearest: min_distance_m });
    setOpening(found && { of: node.id, view: found });
  }, [camera, root, node, looks, here, size.width, size.height]); // the rest is read from the node
  const opens = looks ? opening?.view : undefined;
  const viewText =
    view || byHand || walk
      ? JSON.stringify([opens?.position ?? view?.position, opens?.lookAt ?? view?.lookAt, view?.fov, limits])
      : '';
  const invalidate = useThree((state) => state.invalidate);
  // A changed scene with the same view keeps the visitor's own turn of it.
  useLayoutEffect(() => {
    if (!viewText || !here) return undefined;
    const [from, to, fov, rules] = JSON.parse(viewText) as [unknown, unknown, unknown, LookRules];
    const lens = (camera as PerspectiveCamera).isPerspectiveCamera
      ? (camera as PerspectiveCamera)
      : null;
    const before = {
      position: camera.position.clone(),
      turn: camera.quaternion.clone(),
      fov: lens?.fov,
    };
    const place = point(from);
    if (place) camera.position.set(...place);
    const looksAt = point(to) ?? [0, 0, 0];
    camera.lookAt(...looksAt);
    if (lens && typeof fov === 'number' && fov > 0 && fov < 180) lens.fov = fov;
    lens?.updateProjectionMatrix();
    let stop: (() => void) | undefined;
    if (walk) {
      const walker = new Walker(1, planet?.gravity);
      const world = root.current ?? scene;
      scene.updateMatrixWorld(true);
      walker.see(world);
      const out = arrival && comeOut(world, arrival.from);
      const from = out ? out.at.setY(out.at.y + EYES).toArray() : camera.position.toArray();
      const target = out ? out.towards.toArray() : looksAt;
      walker.start(from, target);
      // Facing what the scene looks at, level. Someone standing on it already faces the same way as before.
      const [x, z] = [target[0] - walker.feet.x, target[2] - walker.feet.z];
      const [dx, dz] = Math.hypot(x, z) > 0.5 ? [x, z] : [target[0] - from[0], target[2] - from[2]];
      const mine = (hands.current ??= walkAround(gl.domElement, ways.start));
      mine.yaw = MathUtils.radToDeg(Math.atan2(-dx, -dz));
      const being = new Being(world, mine, walker, ways, earned.current);
      scene.add(being.figure.group);
      walking.current = { walker, hands: mine, doorways: new Doorways(), being };
      const near = lens?.near;
      if (lens) {
        lens.fov = WALKING_VIEW;
        lens.near = 0.05;
        lens.updateProjectionMatrix();
      }
      stop = () => {
        being.stop();
        walking.current = null;
        if (lens && near !== undefined) lens.near = near;
      };
    } else if (byHand) stop = lookAround(gl.domElement, camera, looksAt, rules, invalidate);
    return () => {
      stop?.();
      camera.position.copy(before.position);
      camera.quaternion.copy(before.turn);
      if (lens && before.fov !== undefined) lens.fov = before.fov;
      lens?.updateProjectionMatrix();
    };
  }, [camera, gl, scene, root, hands, invalidate, byHand, walk, viewText, here, walk ? arrival : null]); // eslint-disable-line react-hooks/exhaustive-deps -- what they may do is kept up to date above

  const shadows = anyShadow(node) && here;
  const switchedOn = useRef(false);
  const switchOn = () => {
    if (!shadows || gl.shadowMap.enabled) return;
    switchedOn.current = true;
    gl.shadowMap.enabled = true;
    remakeSurfaces(scene);
  };
  useLayoutEffect(() => {
    switchOn();
    return () => {
      if (!switchedOn.current) return;
      switchedOn.current = false;
      gl.shadowMap.enabled = false;
      remakeSurfaces(scene);
    };
  }, [gl, scene, shadows]);
  // Looked at before every picture: <Canvas> switches shadows off again each time its page redraws.
  useFrame(switchOn);

  return createElement(
    SurroundingsContext.Provider,
    { value: roomTexture ?? texture },
    children,
    falls || walk ? createElement(SceneBodies, { root, here, falls, air: airNow.current, gravity: life?.planet.gravity, walking, onDoor }) : null
  );
}
