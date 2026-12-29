import { Fragment, createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { Group } from 'three';
import type { R3FNode } from '@holoscript/core';
import { reactingKey, readSceneMotion, type SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { MeshNode } from './MeshNode';
import { ReactionsContext, useSceneReactions } from './SceneReactions';
import { SceneControls, type ControlsLook } from './SceneControls';
import { AnimatedGroup, SceneMotionGroup } from './SceneMotionGroup';
import { SceneSurroundings } from './SceneSurroundings';
import { TextSign } from './TextSign';
import { sameWorld, worldsOf } from '../utils/doors';
import { DrawnTogether } from '../utils/drawnTogether';
import { sceneForWindow } from '../utils/sceneForWindow';
import { useTapped } from '../utils/tapped';
import type { Hands } from '../utils/walkAround';
import { waysIn, type WorldWays } from '../utils/ways';
import type { Walking } from './SceneBodies';

export type SceneIRRenderableKind = 'mesh' | 'light' | 'group';

export interface HoloSceneIRRendererProps {
  node: R3FNode;
  onSelect?: (id: string | null) => void;
  onRemove?: (id: string) => void;
  onRef?: (id: string, ref: unknown) => void;
  selectedId?: string | null;
  isBreakMode?: boolean;
  draftMode?: boolean;
  draftColor?: string;
  /** Let the visitor turn the view and come closer by hand (utils/lookAround.ts). */
  lookAround?: boolean;
  /** Things with `@physics` fall and land (utils/falling.ts). */
  falls?: boolean;
  /** The visitor stands in the scene and walks, instead of looking at it from outside (utils/walkAround.ts). */
  walk?: boolean;
  /** What they may do in it, whatever the scene says. Its own Ways, unless given (utils/ways.ts). */
  way?: SceneWay;
  /** How that is shown to them. The scene's own `controls`, unless given. */
  controls?: ControlsLook;
}

const LIGHT_NODE_TYPES = new Set([
  'ambientLight',
  'directionalLight',
  'pointLight',
  'spotLight',
  'hemisphereLight',
  'rectAreaLight',
]);

const RENDERABLE_PROP_KEYS = new Set([
  'position',
  'rotation',
  'scale',
  'color',
  'intensity',
  'distance',
  'decay',
  'angle',
  'penumbra',
  'groundColor',
  'width',
  'height',
  'castShadow',
  'receiveShadow',
  'visible',
  'shadow-normalBias',
  'userData',
]);

export function sceneIRRenderableKind(type: string): SceneIRRenderableKind {
  if (type === 'mesh') return 'mesh';
  if (LIGHT_NODE_TYPES.has(type)) return 'light';
  return 'group';
}

interface WorldProps extends HoloSceneIRRendererProps {
  ways: WorldWays;
  here: boolean;
  arrival: { from: string } | null;
  hands: { current: Hands | null };
  onDoor: (to: string) => void;
  leads: (to: string) => boolean;
}

interface Visit {
  /** The scene's own name. */
  of: string | undefined;
  here: string | null;
  arrival: { from: string } | null;
}

/** One world. Out of sight it stays as the visitor left it: nothing in it moves, is felt or can be clicked. */
function World(props: WorldProps): ReactElement {
  const { here, arrival, hands, onDoor, leads } = props;
  const root = useRef<Group>(null);
  const walking = useRef<Walking | null>(null);
  const { scene, pointer: clicked } = useSceneReactions(props.node);
  // Whoever is walking may have a Way to earn by using a thing, however they do it.
  const pointer = useMemo(
    () =>
      clicked && {
        ...clicked,
        click(key: string) {
          clicked.click(key);
          const used = reactingKey(props.node, key, 'click');
          const name = used !== null && used.split('.').reduce<R3FNode | undefined>((node, i) => (i === '' ? node : node?.children?.[Number(i)]), props.node)?.id;
          if (name) walking.current?.being.use(name);
        },
      },
    [clicked, props.node]
  );
  const node = useMemo(() => sceneForWindow(scene), [scene]);
  // A click is looked for on everything, seen or not, so what is out of sight is taken off that list.
  useLayoutEffect(() => {
    root.current?.traverse(({ layers }) => (here ? layers.enable(0) : layers.disableAll()));
  }, [here, node]);
  const together = useMemo(() => new DrawnTogether(() => root.current), []);
  useLayoutEffect(() => together.gather());
  useLayoutEffect(() => () => together.clear(), [together]);
  const onPointerUp = useTapped(root);
  const drawn = createElement(ReactionsContext.Provider, { value: here ? pointer : null }, renderSceneIRNode(node, props));
  return createElement(
    SceneSurroundings,
    { node: props.node, root, here, arrival, hands, onDoor, byHand: props.lookAround, falls: props.falls, walk: props.walk, ways: props.ways, walking },
    createElement('group', { ref: root, visible: here, onPointerUp }, drawn),
    createElement('primitive', { object: together.group, visible: here }),
    here && (props.lookAround || props.walk) ? createElement(SceneControls, { node: scene, root, walking: !!props.walk, hands, walker: walking, ways: props.ways, look: props.controls, leads, use: (key: string) => pointer?.click(key) }) : null
  );
}

export function HoloSceneIRRenderer(props: HoloSceneIRRendererProps): ReactElement {
  const worlds = useMemo(() => worldsOf(props.node), [props.node]);
  // Which world the visitor is in, by name; null is the first. The ones they have been to stay as they left them.
  const of = props.node.id;
  const [seen, setVisit] = useState<Visit>({ of, here: null, arrival: null });
  const visit: Visit = seen.of === of ? seen : { of, here: null, arrival: null }; // another scene starts at its first
  const found = visit.here === null ? 0 : worlds.findIndex((world) => sameWorld(world.id, visit.here!));
  const at = Math.max(found, 0);
  const been = useRef(new Set<number>());
  if (found < 0 || seen.of !== of || worlds.length === 1) been.current.clear();
  been.current.add(at);

  const leads = useCallback((to: string) => worlds.some((world) => sameWorld(world.id, to)), [worlds]);
  const onDoor = useCallback(
    (to: string) => {
      const next = worlds.find((world) => sameWorld(world.id, to));
      if (next) setVisit({ of, here: next === worlds[0] ? null : next.id!, arrival: { from: worlds[at].id ?? '' } });
    },
    [worlds, at, of]
  );
  // Another scene, or one the world they were in was taken out of.
  useEffect(() => {
    if (found < 0 || seen.of !== of) setVisit({ of, here: null, arrival: null });
  }, [found, seen, of]);
  // Someone who stopped walking starts again where the scene is looked at from, not at the door.
  const hands = useRef<Hands | null>(null);
  useLayoutEffect(() => {
    if (!props.walk) setVisit((was) => (was.arrival ? { ...was, arrival: null } : was));
    return () => {
      hands.current?.stop();
      hands.current = null;
    };
  }, [props.walk]);

  // A world that says nothing of its own is as the first one: the same hands work everywhere.
  const controlsOf = (world: R3FNode) => props.controls ?? world.controls ?? worlds[0].controls;
  const waysOf = (world: R3FNode): WorldWays => (props.way ? { ways: [], start: props.way } : waysIn(world, worlds[0]));
  const drawn = worlds.map((node, i) =>
    been.current.has(i)
      ? createElement(World, { ...props, controls: controlsOf(node), ways: waysOf(node), key: i, node, here: i === at, arrival: visit.arrival, hands, onDoor, leads })
      : null
  );
  return createElement(Fragment, null, ...drawn);
}

export function renderSceneIRNode(
  node: R3FNode,
  options: Omit<HoloSceneIRRendererProps, 'node'>,
  keyIndex = 0
): ReactElement {
  const kind = sceneIRRenderableKind(node.type);
  const children = (node.children ?? []).map((child: R3FNode, index: number) =>
    renderSceneIRNode(child, options, index)
  );

  if (kind === 'mesh') {
    return createElement(MeshNode, {
      key: node.id ?? stableKey(node, keyIndex),
      node,
      onSelect: options.onSelect,
      onRemove: options.onRemove,
      onRef: options.onRef,
      isSelected: node.id !== undefined && options.selectedId === node.id,
      isBreakMode: options.isBreakMode,
      draftMode: options.draftMode,
      draftColor: options.draftColor,
    });
  }

  if (node.type === 'Text') {
    const key = node.id ?? stableKey(node, keyIndex);
    const sign = createElement(TextSign, { key, node });
    return readSceneMotion(node.props)
      ? createElement(SceneMotionGroup, { key, motion: node.props }, sign)
      : sign;
  }

  const elementType = kind === 'light' ? node.type : 'group';
  const said = renderableProps(node, keyIndex);
  const element =
    node.type === 'group' && node.id
      ? createElement(AnimatedGroup, { key: said.key as string, node, said }, ...children)
      : createElement(elementType, said, ...children);
  if (kind === 'group' && readSceneMotion(node.props)) {
    const key = node.id ?? stableKey(node, keyIndex);
    return createElement(SceneMotionGroup, { key, motion: node.props }, element);
  }
  return element;
}

function renderableProps(node: R3FNode, keyIndex: number): Record<string, unknown> {
  const props: Record<string, unknown> = { key: node.id ?? stableKey(node, keyIndex) };
  if (node.id) props.name = node.id;

  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (value === undefined || key.startsWith('__')) continue;
    if (RENDERABLE_PROP_KEYS.has(key)) props[key] = value;
  }

  if (node.assetMaturity) {
    props.userData = {
      ...(isRecord(props.userData) ? props.userData : {}),
      holoscriptAssetMaturity: node.assetMaturity,
    };
  }

  return props;
}

function stableKey(node: R3FNode, index: number): string {
  return `${node.type}:${node.id ?? index}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
