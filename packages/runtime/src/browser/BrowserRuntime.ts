/**
 * HoloScript Browser Runtime
 *
 * The core engine that loads .holo compositions and renders them in the browser.
 * This is the missing piece that makes HoloScript actually executable.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ScenePanels } from './ScenePanels';
import {
  parseHolo,
  parseHoloScriptPlus,
  type HoloComposition,
  type HoloEventHandler,
  type HoloObjectDecl,
  type HoloPanel,
  type HoloSpatialGroup,
  type HoloTemplate,
  TraitCompositor,
  MATERIAL_PRESETS,
  everyday,
  ownCall,
  type R3FMaterialProps,
} from '@holoscript/core';
import {
  drawsNothing,
  planeLiesFlat,
  modelFile,
  shapeName,
  sizesItsParts,
  takenBack,
} from '@holoscript/core/compiler/scene-render-helpers';
import { bridgeCoreEventBus, emit, on } from '../events.js';
import { isVRCapable } from '../device.js';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { TraitSystem } from '../traits/TraitSystem';
import {
  GrabbableTrait,
  ThrowableTrait,
  CollidableTrait,
  PhysicsTrait,
  GravityTrait,
  TriggerTrait,
  PointableTrait,
  HoverableTrait,
  ClickableTrait,
  DraggableTrait,
  ScalableTrait,
  GlowingTrait,
  TransparentTrait,
  SpinningTrait,
  FloatingTrait,
  BillboardTrait,
  PulseTrait,
  AnimatedTrait,
  LookAtTrait,
  OutlineTrait,
  ProximityTrait,
} from '../traits/InteractionTraits';
import { SceneMotionTrait, withSceneMotion } from '../traits/SceneMotionTrait';
import {
  animatedWord,
  readSceneAnimation,
  readSceneAnimations,
  type SceneAnimation,
} from '@holoscript/core/compiler/scene-render-helpers';
import { SceneAnimationPlayer } from './SceneAnimationPlayer';
import {
  BehaviorTreeTrait,
  EmotionTrait,
  GoalOrientedTrait,
  PerceptionTrait,
  MemoryTrait,
} from '../traits/BehaviorTraits';
import {
  ClothTrait,
  SoftBodyTrait,
  FluidTrait,
  BuoyancyTrait,
  RopeTrait,
  WindTrait,
  JointTrait,
  RigidbodyTrait,
  DestructionTrait,
} from '../traits/PhysicsTraits';
import { neuralAnimationHandler } from '../traits/NeuralAnimationHandler';
import { StatTrait, LuckTrait, EncounterTrait, DropTableTrait } from '../traits/HoloLandTraits';
import {
  RotatableTrait,
  StackableTrait,
  SnappableTrait,
  BreakableTrait,
  CharacterTrait,
  PatrolTrait,
  NetworkedTrait,
  AnchorTrait,
  SpatialAudioTrait,
  ReverbZoneTrait,
  VoiceProximityTrait,
} from '../traits/ExtendedTraits';
import {
  TeleportTrait,
  UIPanelTrait,
  ParticleSystemTrait,
  WeatherTrait,
  DayNightTrait,
  LODTrait,
  HandTrackingTrait,
  HapticTrait,
  PortalTrait,
  MirrorTrait,
} from '../traits/AdvancedTraits';
import {
  AccessibleTrait,
  AltTextTrait,
  HighContrastTrait,
  MotionReducedTrait,
} from '../traits/AccessibilityTraits';
import { ModerationTrait, AntiGriefTrait, TokenGatedTrait } from '../traits/ContentSafetyTraits';
import { DataBindingTrait, WorldStateTrait, SharedWorldTrait } from '../traits/DataSyncTraits';
import {
  FollowTrait,
  OrbitTrait,
  CrowdSimTrait,
  ChainTrait,
  AiCompanionTrait,
  AiNpcBrainTrait,
  LlmAgentTrait,
  GpuParticleTrait,
  GpuPhysicsTrait,
  DeformableTerrainTrait,
  SoftBodyProTrait,
  ComputeTrait,
  ObjectTrackingTrait,
  SensorTrait,
  DigitalTwinTrait,
} from '../traits/BehavioralTraits';
import {
  PositionalTrait,
  AmbisonicsTrait,
  HRTFTrait,
  AudioOcclusionTrait,
  AudioPortalTrait,
  SpatialVoiceTrait,
  HeadTrackedAudioTrait,
} from '../traits/SpatialAudioTraits';
import {
  PlaneDetectionTrait,
  MeshDetectionTrait,
  PersistentAnchorTrait,
  SharedAnchorTrait,
  GeospatialTrait,
  LightEstimationTrait,
  OcclusionTrait,
  CoLocatedTrait,
  ShareplayTrait,
} from '../traits/XRSensingTraits';
import {
  BloomTrait,
  GodRaysTrait,
  VolumetricCloudsTrait,
  VolumetricVideoTrait,
  GaussianSplatTrait,
  NerfTrait,
  PointCloudTrait,
  PhotogrammetryTrait,
  ShadowTrait,
  WebSurfaceTrait,
  SceneReconstructionTrait,
  DepthOfFieldTrait,
  MotionBlurTrait,
  ChromaticAberrationTrait,
  LensFlareTrait,
  AmbientOcclusionTrait,
} from '../traits/RenderPassTraits';
import { InputManager } from '../input/InputManager';
import {
  hasXR,
  isStateRef,
  isHandlerCall,
  asASTNode,
  asModelExt,
  getModelName,
  type DynamicMaterialProps,
  type WindowWithHoloScript,
  type WindowWithModuleExports,
  type ProceduralSkeletonData,
} from '../runtime-types';

// ═══════════════════════════════════════════════════════════════════════════
// INLINED TYPES (from @hololand/world to avoid cross-repo dependency)
// ═══════════════════════════════════════════════════════════════════════════

export interface ActionDefinition {
  name: string;
  params: string[];
  body: unknown;
  /** The id of the thing it is written in, which its steps call `this`. */
  self?: string;
}

interface CompositionLogic {
  actions: Map<string, ActionDefinition>;
  eventHandlers: Map<string, ActionDefinition>;
  /** The `on(Door, "open") { ... }` ones. Several may hear the same event, so none replaces another. */
  listeners: ActionDefinition[];
  frameHandlers: ActionDefinition[];
  keyboardHandlers: Map<string, ActionDefinition>;
}

interface EnvironmentConfig {
  theme?: string;
  skybox?: string | Record<string, unknown>;
  ambientLight?: number;
  grid?: boolean;
  fog?: { color: string; near: number; far: number };
}

interface LoadedComposition {
  state: Record<string, unknown>;
  logic: CompositionLogic;
  environment: EnvironmentConfig;
  objects: ParsedObject[];
  imports: ModuleImport[];
  templates: Map<string, ParsedTemplate>;
  panels?: HoloPanel[];
}

interface ModuleImport {
  source: string;
  specifiers: Array<{ imported: string; local?: string }>;
}

// Trait with optional configuration (e.g., @physics(mass: 2))
interface ParsedTrait {
  name: string;
  config: Record<string, unknown>;
}

interface ParsedTemplate {
  name: string;
  geometry?: string;
  color?: string;
  traits: ParsedTrait[];
  state?: Record<string, unknown>;
  properties: Map<string, unknown>;
  clickHandlers?: HoloEventHandler[];
}

interface ParsedObject {
  id: string;
  /** What the scene calls it. The id is the same, unless another thing has that name already. */
  name?: string;
  /** The id of the thing it is inside. */
  parent?: string;
  type: string;
  // Position is the {x,y,z} object shape (extractPosition() canonicalizes
  // to this); read sites use position.x/.y/.z. Was `[number,number,number]`
  // but every writer assigns the object form via extractPosition (see
  // line ~350, 430, 538) and every reader accesses .x/.y/.z (see ~1439).
  // Fixed 2026-04-25 to unblock deploy.
  position: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number };
  color?: string;
  model?: string;
  traits: ParsedTrait[];
  metadata: Record<string, unknown>;
  /** Runtime properties bag for UI components and model configuration */
  properties?: Record<string, unknown>;
  /** All that is written on it, with what its template says, for its steps and panels to use. */
  written?: Record<string, unknown>;
  // Animation properties
  animation?: string;
  /** Its animations: those that start by themselves, and those a step starts. */
  animations?: SceneAnimation[];
  animationLoop?: boolean;
  skeleton?: string;
  // Patrol/movement properties
  patrol?: number[][];
  patrolSpeed?: number;
  // Directive/action sequence properties
  directive?: string;
  actions?: DirectiveAction[];
  directiveLoop?: boolean;
  reps?: number;
  restTime?: number;
}

// Directive action for sequenced animations
interface DirectiveAction {
  animation?: string;
  reps?: number;
  rest?: number;
  speed?: number;
}

// Directive execution state attached to models
interface DirectiveState {
  actions: DirectiveAction[];
  currentIndex: number;
  currentReps: number;
  isResting: boolean;
  restEndTime: number;
  loop: boolean;
  mixer: THREE.AnimationMixer;
  model: THREE.Object3D;
  gltf: unknown;
}

/** Turns a thing. The language's angles are degrees (docs/guides/objects.md), three.js wants radians. */
function turn(thing: THREE.Object3D, rotation: ParsedObject['rotation']): void {
  const { x, y, z } = rotation ?? {};
  thing.rotation.set(
    ...([x, y, z].map((n) => THREE.MathUtils.degToRad(n || 0)) as [number, number, number])
  );
}

/** An angle as it was written: 45, not 45.00000000000001. */
const inDegrees = (radians: number): number => Number(THREE.MathUtils.radToDeg(radians).toFixed(9));

const saysNothing = (animation: string, id: string): void =>
  console.warn(
    `[HoloScript] The animation "${animation}" on "${id}" says nothing HoloScript can move`
  );

/** The names that lead to what every object shares, where a change would reach the page. */
const SHARED_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** Reads `value[key]`. What every object shares, such as `toString`, is not there. */
function readKey(value: object, key: string): unknown {
  const shared = key in Object.prototype || SHARED_NAMES.has(key);
  if (shared && !Object.prototype.hasOwnProperty.call(value, key)) return undefined;
  return (value as Record<string, unknown>)[key];
}

/** One step into a value: a key of an object, an item of a list, or the length of a text. */
function readPart(value: unknown, key: string): unknown {
  if (typeof value === 'string' && key === 'length') return value.length;
  return isHolder(value) ? readKey(value, key) : undefined;
}

const isPlainObject = (value: unknown) => typeof value === 'object' && !Array.isArray(value);

const isNoValue = (value: unknown) => value === undefined || value === null || Number.isNaN(value);

/** Whether a value has places of its own inside it, as a list or an object does. */
function isHolder(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

/** Where a change goes, and what is there now. */
interface Place {
  read(): unknown;
  write(value: unknown): void;
}

// Minimal composition loader
function loadComposition(source: string, fileType: 'holo' | 'hsplus'): LoadedComposition {
  const result = fileType === 'holo' ? parseHolo(source) : parseHoloScriptPlus(source);

  if (!result.success) {
    throw new Error('Parse failed: ' + (result.errors?.[0]?.message || 'Unknown error'));
  }

  // For .holo files, extract from AST
  if (fileType === 'holo' && result.ast) {
    return extractFromHoloAST(result.ast);
  }

  // For .hsplus files
  return extractFromHsPlusAST(result.ast);
}

/** The `on_click() { ... }` of a thing, in every spelling, or undefined when it has none. */
function clickHandlers(owner: {
  keptHandlers?: HoloEventHandler[];
}): HoloEventHandler[] | undefined {
  const found = owner.keptHandlers?.filter(
    ({ event }) => event === 'on_click' || event === 'onClick'
  );
  return found?.length ? found : undefined;
}

/**
 * The steps of a thing that has a `state { on: false }` of its own: there `state.on` is that thing's,
 * and not the scene's. Any other `state.` is the scene's, as everywhere.
 */
function withItsState<T>(steps: T, own: Record<string, unknown>): T {
  const isOwn = (key: unknown) => typeof key === 'string' && Object.hasOwn(own, key);
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!isHolder(value)) return value;
    const step = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, walk(one)]));
    const { type, object, property, index, target } = step as Record<string, unknown>;
    const from = object as { type?: string; name?: string } | undefined;
    if (type === 'MemberExpression' && from?.type === 'Identifier' && from.name === 'state') {
      if (!index && isOwn(property)) {
        const self = { type: 'Identifier', name: 'this' };
        step.object = { type, object: self, property: 'state', computed: false };
      }
    }
    if (type === 'Assignment' && typeof target === 'string') {
      const [root, key] = target.split('.');
      if (root === 'state' && isOwn(key)) step.target = `this.${target}`;
    }
    return step;
  };
  return walk(steps) as T;
}

/**
 * One world with what its `scene "X" { ... }` blocks hold, as the compilers make it: a name that is
 * taken stays with the one that came first, and so does the environment.
 */
function withScenes(ast: HoloComposition): HoloComposition {
  if (!ast.scenes?.length) return ast;
  const objects = [...(ast.objects ?? [])];
  const taken = new Set(objects.map(({ name }) => name));
  for (const scene of ast.scenes) {
    for (const object of scene.objects) {
      if (taken.has(object.name)) {
        console.warn(
          `[HoloScript] "${object.name}" in scene "${scene.name}" is left out: the name is taken`
        );
        continue;
      }
      taken.add(object.name);
      objects.push(object);
    }
  }
  return {
    ...ast,
    objects,
    environment:
      ast.environment ??
      ast.scenes.find((scene: HoloComposition) => scene.environment)?.environment,
    eventHandlers: [ast, ...ast.scenes].flatMap((part) => part.eventHandlers ?? []),
  };
}

function extractFromHoloAST(source: HoloComposition): LoadedComposition {
  const ast = withScenes(source);
  const objects: ParsedObject[] = [];
  const state: Record<string, unknown> = {};
  const environment: EnvironmentConfig = {};

  // Extract state
  if (ast.state?.properties) {
    for (const prop of ast.state.properties) {
      state[prop.key] = prop.value;
    }
  }

  // Extract environment
  if (ast.environment?.properties) {
    for (const prop of ast.environment.properties) {
      (environment as Record<string, unknown>)[prop.key] = prop.value;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // EXTRACT TEMPLATES FIRST (so objects can inherit from them)
  // ═══════════════════════════════════════════════════════════════════════════
  const templates = new Map<string, ParsedTemplate>();
  const templateAsts = new Map<string, HoloTemplate>();
  for (const template of ast.templates || []) {
    const properties = new Map<string, unknown>();
    if (template.properties) {
      for (const prop of template.properties) {
        properties.set(prop.key, prop.value);
      }
    }

    const geometry = template.properties?.find((p: { key: string }) => p.key === 'geometry')
      ?.value as string | undefined;
    const color = template.properties?.find((p: { key: string }) => p.key === 'color')?.value as
      string | undefined;

    // Extract traits with their configs (preserve @physics(mass: 2) style configs)
    const extractedTraits: ParsedTrait[] = (template.traits || []).map((t: unknown) => {
      if (typeof t === 'string') {
        return { name: t, config: {} };
      }
      const traitObj = t as { name?: string; config?: Record<string, unknown> };
      return {
        name: traitObj.name || String(t),
        config: traitObj.config || {},
      };
    });

    templateAsts.set(template.name, template);
    templates.set(template.name, {
      name: template.name,
      geometry,
      color,
      traits: extractedTraits,
      state: asASTNode(template).state,
      properties,
      clickHandlers: clickHandlers(template),
    });
  }
  // ═══════════════════════════════════════════════════════════════════════════
  // EXTRACT OBJECTS (inheriting from templates via "using" clause)
  // ═══════════════════════════════════════════════════════════════════════════
  const ownListeners: ActionDefinition[] = [];
  const inGroup = (group: HoloSpatialGroup): HoloObjectDecl[] => [
    ...(group.objects ?? []),
    ...(group.groups ?? []).flatMap(inGroup),
  ];
  const outermost = [...(ast.objects ?? []), ...(ast.spatialGroups ?? []).flatMap(inGroup)];
  // A name belongs to the outermost thing that has it. A thing inside another that finds its name
  // taken goes by both: `Lamp.Bulb`.
  const taken = new Set<string>(outermost.map(({ name }) => name));
  const freeName = (name: string, parent: string): string => {
    let id = name;
    for (let n = 1; taken.has(id); n++)
      id = n === 1 ? `${parent}.${name}` : `${parent}.${name}.${n}`;
    taken.add(id);
    return id;
  };
  const addObject = (obj: HoloObjectDecl, id: string, parent?: string): void => {
    // Check if object uses a template (modern composition pattern)
    const templateRef = asASTNode(obj).template;
    const parentTemplate = templateRef ? templates.get(templateRef) : undefined;

    if (templateRef && !parentTemplate) {
      console.warn(`[HoloScript] Object "${obj.name}" uses unknown template "${templateRef}"`);
    }

    // Helper to get property from object or fallback to template
    const getProperty = (key: string): unknown => {
      const objProp = obj.properties?.find((p: { key: string }) => p.key === key)?.value;
      if (objProp !== undefined) return objProp;
      return parentTemplate?.properties.get(key);
    };

    const position = extractPosition(getProperty('position'));
    const scale = extractScale(getProperty('scale'));
    const turned = getProperty('rotation');
    const rotation = turned ? extractPosition(turned) : undefined;

    // Object color/geometry override template color/geometry
    const color = (getProperty('color') as string | undefined) || parentTemplate?.color;
    const geometry = (getProperty('geometry') as string | undefined) || parentTemplate?.geometry;
    const objType = getProperty('type') as string | undefined;
    const model =
      (getProperty('model') as string | undefined) ||
      modelFile({ properties: [{ key: 'geometry', value: geometry }] });

    // Extract animation properties
    const clip = getProperty('animation');
    const animation = typeof clip === 'string' ? clip : undefined;
    const animationLoop = getProperty('animationLoop') as boolean | undefined;
    const skeleton = getProperty('skeleton') as string | undefined;
    const patrol = getProperty('patrol') as number[][] | undefined;
    const patrolSpeed = getProperty('patrolSpeed') as number | undefined;

    // Extract directive properties
    const directive = getProperty('directive') as string | undefined;
    const actions = getProperty('actions') as DirectiveAction[] | undefined;
    const directiveLoop = getProperty('directiveLoop') as boolean | undefined;
    const reps = getProperty('reps') as number | undefined;
    const restTime = getProperty('restTime') as number | undefined;

    // Merge traits: template traits + object traits (object configs override template)
    const objectTraits: ParsedTrait[] = (asASTNode(obj).traits || []).map((t: unknown) => {
      if (typeof t === 'string') return { name: t, config: {} };
      const traitObj = t as { name?: string; config?: Record<string, unknown> };
      return { name: traitObj.name || String(t), config: traitObj.config || {} };
    });
    const templateTraits = parentTemplate?.traits || [];

    // Merge: start with template traits, then add/override with object traits
    const traitMap = new Map<string, ParsedTrait>();
    for (const t of templateTraits) {
      traitMap.set(t.name, { ...t }); // Copy to avoid mutating template
    }
    for (const t of objectTraits) {
      if (traitMap.has(t.name)) {
        // Merge configs - object config overrides template config
        const existing = traitMap.get(t.name)!;
        traitMap.set(t.name, { name: t.name, config: { ...existing.config, ...t.config } });
      } else {
        traitMap.set(t.name, t);
      }
    }
    const ownTraits = Array.from(traitMap.values());
    // `@animated(animation: "pulse")` is `animate: "pulse"` written on the trait.
    const word =
      getProperty('animate') === undefined && animatedWord(traitMap.get('animated')?.config);
    const allTraits = withSceneMotion(ownTraits, word ? (key) => word[key] : getProperty);
    const animations = readSceneAnimations(obj, templateAsts.get(templateRef ?? ''), (name) =>
      saysNothing(name, id)
    );

    const stateOf = (one: unknown) =>
      (one as Pick<HoloObjectDecl, 'state'> | undefined)?.state?.properties ?? [];
    const ownState = Object.fromEntries(
      [...stateOf(parentTemplate), ...stateOf(obj)].map(({ key, value }) => [key, value])
    );

    // `on_click() { ... }` inside the thing, or else inside what it is made with
    for (const handler of clickHandlers(obj as Parameters<typeof clickHandlers>[0]) ??
      parentTemplate?.clickHandlers ??
      []) {
      if (!handler.body.length) {
        console.warn(`[HoloScript] What "${id}" does on a click could not be read, or is empty`);
      }
      ownListeners.push({
        name: `${id}.click`,
        params: handler.parameters.length
          ? handler.parameters.map((parameter: { name: string }) => parameter.name)
          : ['event'],
        body: withItsState(handler.body, ownState),
        self: id,
      });
    }

    const written = structuredClone({
      ...(Object.keys(ownState).length > 0 && { state: ownState }),
      ...Object.fromEntries(parentTemplate?.properties ?? []),
      ...Object.fromEntries((obj.properties ?? []).map(({ key, value }) => [key, value])),
    }) as Record<string, unknown>;
    const nothing = drawsNothing({
      properties: Object.entries(written).map(([key, value]) => ({ key, value })),
      children: obj.children,
      notMadeFrom: parentTemplate ? undefined : templateRef,
    });

    objects.push({
      id,
      name: obj.name,
      parent,
      type: nothing
        ? 'nothing'
        : geometry ||
          (typeof written.mesh === 'string' ? written.mesh : undefined) ||
          objType ||
          'box',
      position,
      rotation,
      scale,
      color,
      model,
      traits: allTraits,
      metadata: {},
      animation,
      animations,
      animationLoop,
      skeleton,
      patrol,
      patrolSpeed,
      directive,
      actions,
      directiveLoop,
      reps,
      restTime,
      written,
    });

    for (const child of obj.children ?? []) {
      addObject(child, freeName(child.name, id), id);
    }
  };
  for (const obj of ast.objects ?? []) addObject(obj, obj.name);

  // A group shows nothing itself. It moves, turns and sizes what is in it.
  const addGroup = (group: HoloSpatialGroup, parent?: string): void => {
    const written = Object.fromEntries(
      (group.properties ?? []).map(({ key, value }: { key: string; value: unknown }) => [
        key,
        value,
      ])
    );
    const id = taken.has(group.name) ? freeName(group.name, parent ?? 'group') : group.name;
    taken.add(id);
    objects.push({
      id,
      name: group.name,
      parent,
      type: 'group',
      position: extractPosition(written.position),
      rotation: extractPosition(written.rotation),
      scale: extractScale(written.scale),
      traits: withSceneMotion([], (key) => written[key]),
      animations: readSceneAnimations({ properties: group.properties }, null, (name) =>
        saysNothing(name, group.name)
      ),
      metadata: {},
      written: structuredClone(written),
    });
    for (const obj of group.objects ?? []) addObject(obj, obj.name, id);
    for (const inner of group.groups ?? []) addGroup(inner, id);
  };
  for (const group of ast.spatialGroups ?? []) addGroup(group);

  // Extract imports
  const imports: ModuleImport[] = [];
  for (const imp of ast.imports || []) {
    imports.push({
      source: imp.source,
      specifiers: imp.specifiers.map((s: { imported: string; local?: string }) => ({
        imported: s.imported,
        local: s.local,
      })),
    });
  }

  // Note: templates already extracted above for object inheritance

  return {
    state,
    environment,
    objects,
    logic: extractLogicFromAST(ast, ownListeners),
    imports,
    templates,
    panels: ast.panels,
  };
}

// Extract logic (actions and event handlers) from AST
function extractLogicFromAST(
  ast: HoloComposition,
  ownListeners: ActionDefinition[] = []
): CompositionLogic {
  const actions = new Map<string, ActionDefinition>();
  const eventHandlers = new Map<string, ActionDefinition>();
  const frameHandlers: ActionDefinition[] = [];
  const keyboardHandlers = new Map<string, ActionDefinition>();

  if (ast.logic) {
    // Extract actions
    for (const action of ast.logic.actions || []) {
      const actionDef: ActionDefinition = {
        name: action.name,
        params: (action.parameters || []).map((p: { name: string }) => p.name),
        body: action.body,
      };
      actions.set(action.name, actionDef);
    }

    // Extract event handlers
    for (const handler of ast.logic.handlers || []) {
      const handlerDef: ActionDefinition = {
        name: handler.event,
        params: (handler.parameters || []).map((p: { name: string }) => p.name),
        body: handler.body,
      };

      // Check for special handlers
      if (handler.event === 'on_frame' || handler.event === 'onFrame') {
        frameHandlers.push(handlerDef);
      } else if (handler.event.startsWith('on_key_') || handler.event.startsWith('onKey')) {
        const key = handler.event.replace(/^on_?[Kk]ey_?/, '');
        keyboardHandlers.set(key, handlerDef);
      } else {
        eventHandlers.set(handler.event, handlerDef);
      }
    }
  }

  const listeners = (ast.eventHandlers ?? []).map((handler: HoloEventHandler) => ({
    name: handler.event,
    params: handler.parameters.map((parameter: { name: string }) => parameter.name),
    body: handler.body,
  }));

  return {
    actions,
    eventHandlers,
    listeners: [...ownListeners, ...listeners],
    frameHandlers,
    keyboardHandlers,
  };
}

/**
 * Bus event names a declared lifecycle hook must listen on.
 *
 * The catalog names hooks with an `on_` prefix while traits emit the bare event. The bus
 * dispatches by literal string, so one spelling alone always misses the other. Listening on
 * both — rather than rewriting either vocabulary — keeps a composition written against either
 * convention working. This duplicates hookListenNames in @holoscript/core constants: runtime
 * typechecks core against its built dist, so it cannot import a helper newer than that build.
 */
export function handlerEventAliases(declaredName: string): string[] {
  const aliases = [declaredName];
  if (declaredName.startsWith('on_')) {
    const bare = declaredName.slice(3);
    // 'on_' alone would strip to '', which matches no event and would subscribe a handler
    // to a name nothing can emit.
    if (bare && bare !== declaredName) aliases.push(bare);
  }
  return aliases;
}

/**
 * Subscribe a composition's declared event handlers to the bus. Returns an unsubscribe.
 *
 * `subscribe` is injectable so the wiring can be tested without a WebGL context; it
 * defaults to the runtime bus composition hooks listen on.
 */
export function subscribeCompositionHandlers(
  handlers: Iterable<readonly [string, ActionDefinition]>,
  run: (handler: ActionDefinition, args: unknown[]) => void,
  subscribe: (event: string, cb: (data: unknown) => void) => () => void = on
): () => void {
  const unsubscribes: Array<() => void> = [];
  for (const [declaredName, handler] of handlers) {
    // One emit carries one event name, so a handler subscribed under both aliases still
    // runs once per emit rather than once per alias.
    for (const alias of handlerEventAliases(declaredName)) {
      unsubscribes.push(subscribe(alias, (data: unknown) => run(handler, [data])));
    }
  }
  // Reloading a composition must not leave the previous one listening.
  return () => {
    for (const off of unsubscribes.splice(0)) off();
  };
}

/** What the .hsplus parser gives for an orb, object or template. */
interface HsPlusNode {
  type: string;
  name: string;
  properties?: Record<string, unknown>;
  traits?: Map<string, unknown>;
}

/**
 * A .hsplus scene, handed to the .holo path in the shape that path reads, so both formats
 * get the same templates, traits and motions.
 */
function extractFromHsPlusAST(ast: unknown): LoadedComposition {
  const objects: unknown[] = [];
  const templates: unknown[] = [];

  const reshape = (node: HsPlusNode) => {
    const { __templateRef: template, ...written } = node.properties ?? {};
    // An orb is a ball unless it, or its template, names a geometry.
    if (node.type === 'orb') written.type ??= 'sphere';
    return {
      name: node.name,
      template,
      properties: Object.entries(written).map(([key, value]) => ({ key, value })),
      traits: [...(node.traits ?? [])].map(([name, config]) => ({
        name,
        config: config && typeof config === 'object' ? config : {},
      })),
    };
  };
  for (const node of (ast as { body?: HsPlusNode[] }).body ?? []) {
    if (node.type === 'orb' || node.type === 'object') objects.push(reshape(node));
    else if (node.type === 'template') templates.push(reshape(node));
  }

  return extractFromHoloAST({ objects, templates } as unknown as HoloComposition);
}

function extractPosition(pos: unknown): { x: number; y: number; z: number } {
  if (!pos) return { x: 0, y: 0, z: 0 };
  if (Array.isArray(pos))
    return { x: Number(pos[0]) || 0, y: Number(pos[1]) || 0, z: Number(pos[2]) || 0 };
  if (typeof pos === 'object') {
    const p = pos as { x?: number; y?: number; z?: number };
    return { x: p.x || 0, y: p.y || 0, z: p.z || 0 };
  }
  return { x: 0, y: 0, z: 0 };
}

function extractScale(scale: unknown): { x: number; y: number; z: number } {
  if (!scale) return { x: 1, y: 1, z: 1 };
  if (typeof scale === 'number') return { x: scale, y: scale, z: scale };
  if (Array.isArray(scale))
    return { x: Number(scale[0]) || 1, y: Number(scale[1]) || 1, z: Number(scale[2]) || 1 };
  if (typeof scale === 'object') {
    const s = scale as { x?: number; y?: number; z?: number };
    return { x: s.x || 1, y: s.y || 1, z: s.z || 1 };
  }
  return { x: 1, y: 1, z: 1 };
}

// ═══════════════════════════════════════════════════════════════════════════
// MODULE LOADER
// ═══════════════════════════════════════════════════════════════════════════

interface LoadedModule {
  source: string;
  exports: Record<string, unknown>;
  templates?: Map<string, ParsedTemplate>;
}

/**
 * Module loader for HoloScript @import directives
 * Handles loading external .holo, .hsplus, .ts, and .js files
 */
class ModuleLoader {
  private cache: Map<string, LoadedModule> = new Map();
  private basePath: string;
  private preloaded: Map<string, Record<string, unknown>> = new Map();

  constructor(basePath: string = '') {
    this.basePath = basePath;
  }

  /**
   * Register a pre-loaded module (for bundled modules)
   */
  register(source: string, exports: Record<string, unknown>): void {
    this.preloaded.set(source, exports);
  }

  /**
   * Load all imports from a composition
   */
  async loadImports(imports: ModuleImport[]): Promise<Map<string, LoadedModule>> {
    const loaded = new Map<string, LoadedModule>();

    for (const imp of imports) {
      try {
        const module = await this.loadModule(imp.source);
        loaded.set(imp.source, module);
      } catch (error) {
        console.warn(`[HoloScript] Failed to load module "${imp.source}":`, error);
      }
    }

    return loaded;
  }

  /**
   * Load a single module
   */
  async loadModule(source: string): Promise<LoadedModule> {
    // Check cache
    if (this.cache.has(source)) {
      return this.cache.get(source)!;
    }

    // Check preloaded
    if (this.preloaded.has(source)) {
      const module: LoadedModule = {
        source,
        exports: this.preloaded.get(source)!,
      };
      this.cache.set(source, module);
      return module;
    }

    // Determine module type from extension
    const ext = source.split('.').pop()?.toLowerCase();

    let module: LoadedModule;

    switch (ext) {
      case 'holo':
      case 'hsplus':
      case 'hs':
        module = await this.loadHoloModule(source);
        break;
      case 'ts':
      case 'js':
        module = await this.loadJSModule(source);
        break;
      default:
        // Try as JavaScript module
        module = await this.loadJSModule(source);
    }

    this.cache.set(source, module);
    return module;
  }

  /**
   * Load a HoloScript module (.holo, .hsplus, .hs)
   */
  private async loadHoloModule(source: string): Promise<LoadedModule> {
    const resolvedPath = this.resolvePath(source);
    const response = await fetch(resolvedPath);

    if (!response.ok) {
      throw new Error(`Failed to fetch ${source}: ${response.status}`);
    }

    const content = await response.text();
    const fileType = source.endsWith('.holo') ? 'holo' : 'hsplus';
    const composition = loadComposition(content, fileType);

    // Export templates and state as module exports
    const exports: Record<string, unknown> = { ...composition.state };

    // Export templates
    for (const [name, template] of composition.templates) {
      exports[name] = template;
    }

    return {
      source,
      exports,
      templates: composition.templates,
    };
  }

  /**
   * Load a JavaScript/TypeScript module
   */
  private async loadJSModule(source: string): Promise<LoadedModule> {
    const resolvedPath = this.resolvePath(source);

    try {
      // Use dynamic import for ES modules
      const module = await import(/* webpackIgnore: true */ resolvedPath);
      return {
        source,
        exports: module,
      };
    } catch (_error) {
      // Fallback to script loading for non-module scripts
      const exports = await this.loadViaScript(resolvedPath);
      return {
        source,
        exports,
      };
    }
  }

  /**
   * Load via script tag fallback
   */
  private loadViaScript(path: string): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = path;
      script.type = 'module';

      script.onload = () => {
        // Assume exports are attached to window
        const exportName = path
          .split('/')
          .pop()
          ?.replace(/\.[^.]+$/, '');
        const exports =
          (window as unknown as WindowWithModuleExports)[exportName || 'module'] || {};
        // @ts-expect-error - TS2345 structural type mismatch
        resolve(exports);
      };

      script.onerror = () => reject(new Error(`Failed to load script: ${path}`));
      document.head.appendChild(script);
    });
  }

  /**
   * Resolve relative path
   */
  private resolvePath(source: string): string {
    if (source.startsWith('http://') || source.startsWith('https://') || source.startsWith('/')) {
      return source;
    }
    return this.basePath ? `${this.basePath}/${source}` : source;
  }

  /**
   * Clear module cache
   */
  clearCache(): void {
    this.cache.clear();
  }
}

// Global module loader instance
const moduleLoader = new ModuleLoader();

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

export interface RuntimeConfig {
  container?: HTMLElement; // Optional if existing renderer provided
  mode: 'web' | 'vr' | 'ar' | 'manual'; // manual = driven by external loop
  features?: {
    monaco?: boolean;
    brittney?: boolean;
    networking?: boolean;
    xr?: boolean;
  };
  quality?: 'low' | 'medium' | 'high' | 'ultra';
  // External context injection (for React Three Fiber etc)
  scene?: THREE.Scene;
  camera?: THREE.PerspectiveCamera;
  renderer?: THREE.WebGLRenderer;
}

export interface HoloScriptRuntime {
  load(source: string): void;
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void;

  // State access
  getState(): Record<string, unknown>;
  setState(key: string, value: unknown): void;

  // VR/AR
  supportsVR(): boolean;
  supportsAR(): boolean;
  enterVR(): Promise<void>;
  enterAR(): Promise<void>;
  exitXR(): void;

  // Events
  on(event: string, handler: (data: unknown) => void): () => void;
  emit(event: string, data?: unknown): void;

  // Actions
  executeAction(name: string, ...args: unknown[]): unknown;

  // Visual Regression
  captureSnapshot(): Promise<string>;

  // Cleanup
  dispose(): void;
}

// ═══════════════════════════════════════════════════════════════════════════
// RUNTIME IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════════════════

class BrowserRuntime implements HoloScriptRuntime {
  private config: RuntimeConfig;
  private composition: LoadedComposition | null = null;
  // Live subscription for the loaded composition's declared hooks. Held so a reload can
  // detach the previous composition's handlers before attaching the new ones.
  private unsubscribeHandlers: (() => void) | null = null;
  private answersDeep = 0;
  /** How many calls run in one another at this moment. */
  private callsDeep = 0;
  private answersStopped = false;
  private panels: ScenePanels | null = null;
  /** Set while a panel's text is worked out: whether a value it needs was not there. */
  private readout: { missing: boolean } | null = null;
  // Forwards core-bus traffic (where traits emit) onto this runtime's bus (where declared
  // hooks listen). Held so dispose can detach it.
  private unbridgeCoreBus: (() => void) | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls | null = null;
  private objectMap: Map<string, THREE.Object3D> = new Map();
  private standIns: Map<string, THREE.Object3D> = new Map();
  private uiComponents: Map<string, UIComponent> = new Map();
  private animationId: number | null = null;
  private animationMixers: THREE.AnimationMixer[] = [];
  private proceduralAnimatedObjects: THREE.Object3D[] = [];
  private patrollingObjects: THREE.Object3D[] = [];
  private directiveObjects: DirectiveState[] = []; // Objects with action sequences
  private isRunning: boolean = false;
  private isPaused: boolean = false;
  private state: Record<string, unknown> = {};
  private actionContext: ActionContext;
  private physicsWorld: PhysicsWorld;
  private traitSystem: TraitSystem;
  private animations = new SceneAnimationPlayer(
    (id) => this.objectMap.get(id),
    (object, look, value) => this.updateObjectProperty(object, look, value)
  );
  private traitCompositor: TraitCompositor;
  private inputManager: InputManager;

  // FPS tracking
  private frameCount: number = 0;
  private lastFpsTime: number = 0;
  private currentFps: number = 60;

  // Reactive bindings: stateKey -> Set of component IDs
  private reactiveBindings: Map<string, Set<string>> = new Map();

  constructor(config: RuntimeConfig) {
    this.config = {
      container: config.container as HTMLElement, // Force cast, validated later if needed
      mode: config.mode || 'web',
      features: {
        monaco: config.features?.monaco ?? true,
        brittney: config.features?.brittney ?? false,
        networking: config.features?.networking ?? false,
        xr: config.features?.xr ?? true,
      },
      quality: config.quality || 'medium',
    };

    // Initialize Three.js
    if (config.scene && config.camera && config.renderer) {
      // Use injected context
      this.scene = config.scene;
      this.camera = config.camera;
      this.renderer = config.renderer;
    } else {
      // Create new context
      const root = config.container;
      if (!root) throw new Error('Container required for standalone mode');

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x0f0f1a);

      this.camera = new THREE.PerspectiveCamera(
        75,
        root.clientWidth / root.clientHeight,
        0.1,
        1000
      );
      this.camera.position.set(0, 2, 5);

      this.renderer = new THREE.WebGLRenderer({
        antialias: this.config.quality !== 'low',
        alpha: true,
        preserveDrawingBuffer: true,
      });
      this.renderer.setSize(root.clientWidth, root.clientHeight);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = this.config.quality !== 'low';
      this.renderer.xr.enabled = this.config.features?.xr ?? true;
      root.appendChild(this.renderer.domElement);
    }

    // Controls
    if (this.config.mode === 'web') {
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
    }

    // Lighting
    this.setupDefaultLighting();

    // Create action execution context
    this.actionContext = this.createActionContext();

    // Physics
    this.physicsWorld = new PhysicsWorld({ gravity: [0, -9.82, 0] });

    // Traits - register all interaction traits
    this.traitSystem = new TraitSystem(this.physicsWorld);
    this.traitCompositor = new TraitCompositor();
    // Interaction traits
    this.traitSystem.register(GrabbableTrait);
    this.traitSystem.register(ThrowableTrait);
    this.traitSystem.register(CollidableTrait);
    this.traitSystem.register(PhysicsTrait);
    this.traitSystem.register(GravityTrait);
    this.traitSystem.register(TriggerTrait);
    this.traitSystem.register(PointableTrait);
    this.traitSystem.register(HoverableTrait);
    this.traitSystem.register(ClickableTrait);
    this.traitSystem.register(DraggableTrait);
    this.traitSystem.register(ScalableTrait);
    // Visual traits
    this.traitSystem.register(GlowingTrait);
    this.traitSystem.register(TransparentTrait);
    this.traitSystem.register(SpinningTrait);
    this.traitSystem.register(SceneMotionTrait);
    this.traitSystem.register(FloatingTrait);
    this.traitSystem.register(BillboardTrait);
    this.traitSystem.register(PulseTrait);
    this.traitSystem.register(AnimatedTrait);
    this.traitSystem.register(LookAtTrait);
    this.traitSystem.register(OutlineTrait);
    this.traitSystem.register(ProximityTrait);
    // AI/Behavior traits
    this.traitSystem.register(BehaviorTreeTrait);
    this.traitSystem.register(EmotionTrait);
    this.traitSystem.register(GoalOrientedTrait);
    this.traitSystem.register(PerceptionTrait);
    this.traitSystem.register(MemoryTrait);
    // Physics traits (9)
    this.traitSystem.register(ClothTrait);
    this.traitSystem.register(SoftBodyTrait);
    this.traitSystem.register(FluidTrait);
    this.traitSystem.register(BuoyancyTrait);
    this.traitSystem.register(RopeTrait);
    this.traitSystem.register(WindTrait);
    this.traitSystem.register(JointTrait);
    this.traitSystem.register(RigidbodyTrait);
    this.traitSystem.register(DestructionTrait);
    // Extended traits (11)
    this.traitSystem.register(RotatableTrait);
    this.traitSystem.register(StackableTrait);
    this.traitSystem.register(SnappableTrait);
    this.traitSystem.register(BreakableTrait);
    this.traitSystem.register(CharacterTrait);
    this.traitSystem.register(PatrolTrait);
    this.traitSystem.register(NetworkedTrait);
    this.traitSystem.register(AnchorTrait);
    this.traitSystem.register(SpatialAudioTrait);
    this.traitSystem.register(ReverbZoneTrait);
    this.traitSystem.register(VoiceProximityTrait);

    // Advanced traits (VR interaction, environment, effects)
    this.traitSystem.register(TeleportTrait);
    this.traitSystem.register(UIPanelTrait);
    this.traitSystem.register(ParticleSystemTrait);
    this.traitSystem.register(WeatherTrait);
    this.traitSystem.register(DayNightTrait);
    this.traitSystem.register(LODTrait);
    this.traitSystem.register(HandTrackingTrait);
    this.traitSystem.register(HapticTrait);
    this.traitSystem.register(PortalTrait);
    this.traitSystem.register(MirrorTrait);

    // Motion-matching bridge (idea-run-3 RULING 2 — per-trait runtime wrapper)
    this.traitSystem.register(neuralAnimationHandler);

    // HoloLand sovereign trait family (merge 5a8ea2191)
    this.traitSystem.register(StatTrait);
    this.traitSystem.register(LuckTrait);
    this.traitSystem.register(EncounterTrait);
    this.traitSystem.register(DropTableTrait);

    // Accessibility traits
    this.traitSystem.register(AccessibleTrait);
    this.traitSystem.register(AltTextTrait);
    this.traitSystem.register(HighContrastTrait);
    this.traitSystem.register(MotionReducedTrait);

    // Content safety traits
    this.traitSystem.register(ModerationTrait);
    this.traitSystem.register(AntiGriefTrait);
    this.traitSystem.register(TokenGatedTrait);

    // Data sync traits
    this.traitSystem.register(DataBindingTrait);
    this.traitSystem.register(WorldStateTrait);
    this.traitSystem.register(SharedWorldTrait);

    // Tier-1 behavioral traits (research/2026-06-15_trait-parity-and-tsx-deprecation.md §4.2)
    // Movement / spatial
    this.traitSystem.register(FollowTrait);
    this.traitSystem.register(OrbitTrait);
    this.traitSystem.register(CrowdSimTrait);
    this.traitSystem.register(ChainTrait);
    // AI / agent stubs (visual feedback + event dispatch; server-authoritative inference)
    this.traitSystem.register(AiCompanionTrait);
    this.traitSystem.register(AiNpcBrainTrait);
    this.traitSystem.register(LlmAgentTrait);
    // GPU paths with CPU fallback
    this.traitSystem.register(GpuParticleTrait);
    this.traitSystem.register(GpuPhysicsTrait);
    // Advanced physics
    this.traitSystem.register(DeformableTerrainTrait);
    this.traitSystem.register(SoftBodyProTrait);
    // WebGPU compute stub
    this.traitSystem.register(ComputeTrait);
    // AR / IoT / digital twin annotations
    this.traitSystem.register(ObjectTrackingTrait);
    this.traitSystem.register(SensorTrait);
    this.traitSystem.register(DigitalTwinTrait);

    // Tier-4 spatial-audio traits (research/2026-06-15_trait-parity-and-tsx-deprecation.md §4.2 Tier 4)
    this.traitSystem.register(PositionalTrait);
    this.traitSystem.register(AmbisonicsTrait);
    this.traitSystem.register(HRTFTrait);
    this.traitSystem.register(AudioOcclusionTrait);
    this.traitSystem.register(AudioPortalTrait);
    this.traitSystem.register(SpatialVoiceTrait);
    this.traitSystem.register(HeadTrackedAudioTrait);

    // Tier-3 AR/XR sensing traits (research/2026-06-15_trait-parity-and-tsx-deprecation.md §4.2 Tier 3)
    this.traitSystem.register(PlaneDetectionTrait);
    this.traitSystem.register(MeshDetectionTrait);
    this.traitSystem.register(PersistentAnchorTrait);
    this.traitSystem.register(SharedAnchorTrait);
    this.traitSystem.register(GeospatialTrait);
    this.traitSystem.register(LightEstimationTrait);
    this.traitSystem.register(OcclusionTrait);
    this.traitSystem.register(CoLocatedTrait);
    this.traitSystem.register(ShareplayTrait);

    // Tier-2 render-pass / post-FX traits (research/2026-06-15_trait-parity-and-tsx-deprecation.md §4.2 Tier 2)
    // Post-FX markers (signal scene.userData.holoPostFX for EffectComposer pickup)
    this.traitSystem.register(BloomTrait);
    this.traitSystem.register(GodRaysTrait);
    this.traitSystem.register(DepthOfFieldTrait);
    this.traitSystem.register(MotionBlurTrait);
    this.traitSystem.register(ChromaticAberrationTrait);
    this.traitSystem.register(AmbientOcclusionTrait);
    // Geometry-producing render traits
    this.traitSystem.register(VolumetricCloudsTrait);
    this.traitSystem.register(VolumetricVideoTrait);
    this.traitSystem.register(GaussianSplatTrait);
    this.traitSystem.register(NerfTrait);
    this.traitSystem.register(PointCloudTrait);
    this.traitSystem.register(PhotogrammetryTrait);
    this.traitSystem.register(ShadowTrait);
    this.traitSystem.register(WebSurfaceTrait);
    this.traitSystem.register(SceneReconstructionTrait);
    this.traitSystem.register(LensFlareTrait);

    // Input
    this.inputManager = new InputManager(
      this.scene,
      this.camera,
      this.renderer.domElement,
      this.clicked
    );

    // Handle resize
    window.addEventListener('resize', this.handleResize.bind(this));

    // Keyboard events
    window.addEventListener('keydown', this.handleKeyDown.bind(this));
    window.addEventListener('keyup', this.handleKeyUp.bind(this));
  }

  async load(source: string): Promise<void> {
    try {
      // Detect file type from source
      const fileType =
        source.includes('composition') || /^scene\b.*\{/m.test(source) ? 'holo' : 'hsplus';

      // Load the composition
      this.composition = loadComposition(source, fileType);
      this.animations.clear();
      // Wire the declared lifecycle hooks to the bus. extractLogicFromAST collects them into
      // logic.eventHandlers; without this subscription an author's `on_memory_recalled { ... }`
      // parses and never runs. Detach first so a reload does not leave the old composition
      // listening. Traits emit on core's shared bus, so the bridge is the other half.
      this.unsubscribeHandlers?.();
      this.unsubscribeHandlers = subscribeCompositionHandlers(
        [
          ...this.composition.logic.eventHandlers,
          ...this.composition.logic.listeners.map((listener) => [listener.name, listener] as const),
        ],
        (handler, args) => this.answer(handler, args)
      );
      this.unbridgeCoreBus?.();
      this.unbridgeCoreBus = bridgeCoreEventBus();
      // Load module imports
      if (this.composition.imports.length > 0) {
        const modules = await moduleLoader.loadImports(this.composition.imports);

        // Make imported templates available
        for (const [modSource, module] of modules) {
          if (module.templates) {
            for (const [name, template] of module.templates) {
              this.composition.templates.set(name, template);
            }
          }

          // Make other exports available in state
          const matchingImport: ModuleImport | undefined = this.composition.imports.find(
            (i) => i.source === modSource
          );
          if (matchingImport) {
            for (const spec of matchingImport.specifiers) {
              const exportName: string = spec.imported;
              const localName: string = spec.local || spec.imported;
              if (module.exports[exportName] !== undefined) {
                this.state[localName] = module.exports[exportName];
              }
            }
          }
        }
      }

      // Initialize state
      this.state = { ...this.state, ...this.composition.state };

      // Apply environment (only if managing scene environment fully)
      if (this.config.mode !== 'manual') {
        this.applyEnvironment(this.composition.environment);
      }

      // Build scene from world
      this.buildScene();
      this.buildPanels();

      emit('runtime:loaded', { composition: this.composition });
    } catch (error) {
      console.error('Failed to load composition:', error);
      emit('runtime:error', { error });
    }
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.isPaused = false;

    this.renderLoop();
    emit('runtime:started');
  }

  stop(): void {
    this.isRunning = false;
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    emit('runtime:stopped');
  }

  pause(): void {
    this.isPaused = true;
    emit('runtime:paused');
  }

  resume(): void {
    this.isPaused = false;
    emit('runtime:resumed');
  }

  getState(): Record<string, unknown> {
    return { ...this.state };
  }

  setState(key: string, value: unknown): void {
    const keys = key.split('.');
    if (keys.some((name) => SHARED_NAMES.has(name))) {
      console.error(`[HoloScript] '${key}' is not a name that can be changed`);
      return;
    }
    let current: Record<string, unknown> = this.state;

    for (let i = 0; i < keys.length - 1; i++) {
      if (
        !(keys[i] in current) ||
        typeof current[keys[i]] !== 'object' ||
        current[keys[i]] === null
      ) {
        current[keys[i]] = {};
      }
      current = current[keys[i]] as Record<string, unknown>;
    }

    current[keys[keys.length - 1]] = value;
    emit('state:changed', { key, value });

    // Trigger reactive updates
    this.updateReactiveBindings(key);
  }

  supportsVR(): boolean {
    return isVRCapable() && (this.config.features?.xr ?? true);
  }

  supportsAR(): boolean {
    return 'xr' in navigator && (this.config.features?.xr ?? true);
  }

  async enterVR(): Promise<void> {
    if (!this.supportsVR()) {
      throw new Error('VR not supported');
    }

    if (!hasXR(navigator)) throw new Error('WebXR not available');
    const session = await navigator.xr.requestSession('immersive-vr');
    this.renderer.xr.setSession(session);
    this.inputManager.setupVR(this.renderer);
    emit('xr:entered', { type: 'vr' });
  }

  async enterAR(): Promise<void> {
    if (!this.supportsAR()) {
      throw new Error('AR not supported');
    }

    if (!hasXR(navigator)) throw new Error('WebXR not available');
    const session = await navigator.xr.requestSession('immersive-ar');
    this.renderer.xr.setSession(session);
    emit('xr:entered', { type: 'ar' });
  }

  exitXR(): void {
    const session = this.renderer.xr.getSession();
    if (session) {
      session.end();
    }
    emit('xr:exited');
  }

  on(event: string, handler: (data: unknown) => void): () => void {
    return on(event, handler);
  }

  emit(event: string, data?: unknown): void {
    emit(event, data);
  }

  executeAction(name: string, ...args: unknown[]): unknown {
    const action = this.composition?.logic.actions.get(name);
    if (!action) {
      console.warn(`Action not found: ${name}`);
      return undefined;
    }

    return this.runAction(action, args);
  }

  async captureSnapshot(): Promise<string> {
    if (!this.renderer) {
      throw new Error('Renderer not initialized');
    }

    // Explicitly render to ensure we have the latest frame if preserveDrawingBuffer is true
    this.renderer.render(this.scene, this.camera);

    // Get the data URL from the canvas
    return this.renderer.domElement.toDataURL('image/png');
  }

  dispose(): void {
    this.stop();

    // Detach the composition's declared hooks and the core-bus bridge, or a disposed runtime
    // keeps running actions against a torn-down scene every time a trait emits.
    this.unsubscribeHandlers?.();
    this.unsubscribeHandlers = null;
    this.unbridgeCoreBus?.();
    this.unbridgeCoreBus = null;

    // Cleanup Three.js
    this.inputManager.dispose();
    this.renderer.dispose();
    this.controls?.dispose();

    // Remove from DOM
    this.renderer.domElement.remove();

    this.panels?.dispose();
    this.panels = null;

    // Cleanup UI components
    this.uiComponents.forEach((component) => component.dispose());
    this.uiComponents.clear();

    // Remove event listeners
    window.removeEventListener('resize', this.handleResize.bind(this));
    window.removeEventListener('keydown', this.handleKeyDown.bind(this));
    window.removeEventListener('keyup', this.handleKeyUp.bind(this));

    emit('runtime:disposed');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIVATE METHODS
  // ═══════════════════════════════════════════════════════════════════════════

  private setupDefaultLighting(): void {
    const ambient = new THREE.AmbientLight(0x404040, 0.4);
    this.scene.add(ambient);

    const directional = new THREE.DirectionalLight(0xffffff, 0.8);
    directional.position.set(10, 20, 10);
    directional.castShadow = this.config.quality !== 'low';
    this.scene.add(directional);
  }

  private applyEnvironment(env: LoadedComposition['environment']): void {
    if (env.skybox) {
      this.loadSkybox(env.skybox);
    }

    if (env.ambientLight !== undefined) {
      const ambient = this.scene.children.find(
        (c) => c instanceof THREE.AmbientLight
      ) as THREE.AmbientLight;
      if (ambient) {
        ambient.intensity = env.ambientLight;
      }
    }

    if (env.grid) {
      const grid = new THREE.GridHelper(20, 20, 0x444444, 0x222222);
      this.scene.add(grid);
    }

    if (env.theme === 'developer-dark') {
      this.scene.background = new THREE.Color(0x0f0f1a);
    }
  }

  private loadSkybox(skybox: string | Record<string, unknown>): void {
    // `{ type: "gradient", top: "#050510", bottom: "#16213e" }` or `{ type: "solid", color: "#111" }`
    if (typeof skybox !== 'string') {
      const top = skybox.top ?? skybox.topColor ?? skybox.color;
      const bottom = skybox.bottom ?? skybox.bottomColor ?? top;
      if (typeof top !== 'string' || typeof bottom !== 'string') {
        console.warn('[HoloScript] Unknown skybox:', skybox);
        this.scene.background = new THREE.Color(0x1a1a2e);
      } else if (top === bottom) {
        this.scene.background = new THREE.Color(top);
      } else {
        const colours = [bottom, top].flatMap((colour) => [
          ...new THREE.Color(colour).toArray().map((part) => Math.round(part * 255)),
          255,
        ]);
        // Two dots, one above the other, blended into each other.
        const sky = new THREE.DataTexture(new Uint8Array(colours), 1, 2);
        sky.magFilter = THREE.LinearFilter;
        sky.needsUpdate = true;
        this.scene.background = sky;
      }
      return;
    }

    // Handle preset skyboxes
    const presets: Record<string, number> = {
      nebula: 0x1a1a2e,
      sunset: 0xff7f50,
      night: 0x0a0a1a,
      'dev-gradient': 0x0f0f1a,
      space: 0x000011,
      forest: 0x1a3a1a,
      ocean: 0x1a3a5a,
    };

    if (skybox in presets) {
      this.scene.background = new THREE.Color(presets[skybox]);
    } else if (skybox.startsWith('#')) {
      this.scene.background = new THREE.Color(skybox);
    } else if (skybox.includes('.') || skybox.startsWith('http')) {
      // Load texture URL (HDR or image)
      if (skybox.endsWith('.hdr')) {
        // For HDR, would need RGBELoader - fallback to color for now

        this.scene.background = new THREE.Color(0x1a1a2e);
      } else {
        // Load standard image texture as equirectangular
        const loader = new THREE.TextureLoader();
        loader.load(
          skybox,
          (texture) => {
            texture.mapping = THREE.EquirectangularReflectionMapping;
            this.scene.background = texture;
            this.scene.environment = texture;
          },
          undefined,
          (error) => {
            console.warn('[HoloScript] Failed to load skybox texture:', error);
            this.scene.background = new THREE.Color(0x1a1a2e);
          }
        );
      }
    } else {
      // Unknown skybox, use default
      console.warn('[HoloScript] Unknown skybox preset:', skybox);
      this.scene.background = new THREE.Color(0x1a1a2e);
    }
  }

  private buildScene(): void {
    if (!this.composition) {
      console.warn('[HoloScript] No composition to build');
      return;
    }

    // Iterate through parsed objects
    for (const obj of this.composition.objects) {
      this.createSceneObject(obj);
    }
  }

  /** Puts the scene's panels on the page, in place of those of the scene before. */
  private buildPanels(): void {
    this.panels?.dispose();
    this.panels = null;
    const panels = this.composition?.panels;
    if (!panels?.length || typeof document === 'undefined') return;
    const start = ({ event, parameters, body }: HoloEventHandler, value?: unknown) =>
      this.runAction(
        { name: event, params: parameters.map(({ name }: { name: string }) => name), body },
        [value]
      );
    this.panels = new ScenePanels(this.config.container || document.body, panels, {
      run: (steps, value) => void start(steps, value),
      read: (steps) => {
        const readout = (this.readout = { missing: false });
        try {
          const value = start(steps);
          return readout.missing || isNoValue(value) || isPlainObject(value)
            ? undefined
            : String(value);
        } catch {
          return undefined;
        } finally {
          this.readout = null;
        }
      },
    });
  }

  /**
   * What a thing is put into: the thing it is inside, or the scene. While that one is still loading,
   * a stand-in with its place, turn and size.
   */
  private holderOf(obj: ParsedObject): THREE.Object3D {
    if (!obj.parent) return this.scene;
    const made = this.objectMap.get(obj.parent) ?? this.standIns.get(obj.parent);
    if (made) return this.partsOf(made);
    const standIn = new THREE.Group();
    this.standIns.set(obj.parent, standIn);
    const parent = this.composition?.objects.find(({ id }) => id === obj.parent);
    if (parent) {
      const { position, rotation, scale } = parent;
      standIn.position.set(position?.x || 0, position?.y || 0, position?.z || 0);
      turn(standIn, rotation);
      standIn.scale.set(scale?.x || 1, scale?.y || 1, scale?.z || 1);
      standIn.userData = { holoObject: parent };
      this.holderOf(parent).add(standIn);
    } else {
      this.scene.add(standIn);
    }
    return this.partsOf(standIn);
  }

  /**
   * What the parts of a thing are put into. A part keeps its own size, so it is a holder in the thing
   * that takes back the size the thing has at rest (core's SceneParts.ts). A group, and a thing that
   * says `scale_parts: true`, holds them itself.
   */
  private partsOf(made: THREE.Object3D): THREE.Object3D {
    const thing = made.userData.holoObject as ParsedObject | undefined;
    if (!thing || thing.type === 'group' || sizesItsParts(thing.written?.scale_parts)) return made;
    const own = made.children.find((child) => child.userData.holdsParts);
    if (own) return own;
    const holder = new THREE.Group();
    holder.userData = { holdsParts: true };
    this.takeBackSize(holder, thing.scale);
    made.add(holder);
    return holder;
  }

  private takeBackSize(
    holder: THREE.Object3D,
    { x, y, z }: { x: number; y: number; z: number }
  ): void {
    holder.scale.set(...takenBack([x || 1, y || 1, z || 1]));
  }

  /** A size that is set, and not grown into, is of the thing alone. */
  private setProperty(thing: THREE.Object3D, look: string, value: unknown): void {
    this.updateObjectProperty(thing, look, value);
    const holder = thing.children.find((child) => child.userData.holdsParts);
    if (look.startsWith('scale') && holder) this.takeBackSize(holder, thing.scale);
  }

  /** What waited in the stand-in goes into the thing itself, and from then on moves with it. */
  private takeOver(id: string, made: THREE.Object3D): void {
    const standIn = this.standIns.get(id);
    if (!standIn) return;
    this.standIns.delete(id);
    if (standIn.children.length) made.add(...standIn.children);
    standIn.removeFromParent();
  }

  /**
   * A click on a thing is told to that thing, and then to each thing it is inside, as it is on a
   * web page. `event.target` is the name of the one that was clicked.
   */
  private readonly clicked = (hit: THREE.Object3D, point: THREE.Vector3): void => {
    const things: ParsedObject[] = [];
    for (let at: THREE.Object3D | null = hit; at; at = at.parent) {
      const thing = at.userData.holoObject as ParsedObject | undefined;
      if (thing) things.push(thing);
    }
    if (!things.length) return;
    const event = { target: things[0].name ?? things[0].id, point: point.toArray() };
    for (const { id } of things) emit(`${id}.click`, event);
  };

  /** As large as its `width` and `height` say, lying or standing (docs/guides/objects.md). */
  private planeOf(written: Record<string, unknown>): THREE.BufferGeometry {
    const [wide, high] = [written.width, written.height].map((n) =>
      typeof n === 'number' ? n : 1
    );
    const plane = new THREE.PlaneGeometry(wide, high);
    return planeLiesFlat(written) ? plane.rotateX(-Math.PI / 2) : plane;
  }

  private createSceneObject(obj: ParsedObject): void {
    for (const animation of obj.animations ?? []) {
      if (animation.starts) this.animations.play(obj.id, animation);
    }
    const type = obj.type;

    // Check for UI components
    if (type.startsWith('ui-')) {
      this.createUIComponent(obj);
      return;
    }

    // Check for model (GLB/GLTF)
    if (type === 'model' || obj.model) {
      this.loadModel(obj);
      return;
    }

    if (type === 'group') {
      const group = new THREE.Group();
      group.position.set(obj.position.x, obj.position.y, obj.position.z);
      turn(group, obj.rotation);
      group.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);
      group.name = obj.id;
      group.userData = { holoObject: obj };
      this.holderOf(obj).add(group);
      this.objectMap.set(obj.id, group);
      for (const { name, config } of obj.traits) this.traitSystem.apply(group, name, config);
      return;
    }

    // Create 3D object
    let geometry: THREE.BufferGeometry;
    const radius = typeof obj.written?.radius === 'number' ? obj.written.radius : 0.5;
    switch (shapeName(type)) {
      case 'nothing': // only what is in it is seen
        geometry = new THREE.BufferGeometry();
        break;
      case 'tetrahedron':
        geometry = new THREE.TetrahedronGeometry(radius);
        break;
      case 'octahedron':
        geometry = new THREE.OctahedronGeometry(radius);
        break;
      case 'dodecahedron':
        geometry = new THREE.DodecahedronGeometry(radius);
        break;
      case 'icosahedron':
        geometry = new THREE.IcosahedronGeometry(radius);
        break;
      case 'circle':
        geometry = new THREE.CircleGeometry(radius, 32);
        break;
      case 'ring':
        geometry = new THREE.RingGeometry(0.3, 0.5, 32);
        break;
      case 'sphere':
        geometry = new THREE.SphereGeometry(0.5, 32, 32);
        break;
      case 'cube':
        geometry = new THREE.BoxGeometry(1, 1, 1);
        break;
      case 'plane':
        geometry = this.planeOf(obj.written ?? {});
        break;
      case 'cylinder':
        geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
        break;
      case 'cone':
        geometry = new THREE.ConeGeometry(0.5, 1, 32);
        break;
      case 'torus':
        geometry = new THREE.TorusGeometry(0.5, 0.2, 16, 100);
        break;
      default:
        geometry = new THREE.BoxGeometry(1, 1, 1);
    }

    // Material - check both color and properties.color for compatibility
    const color = obj.color || obj.properties?.color || '#00d4ff';
    // Helper to check if object has a trait by name
    const hasTrait = (name: string) => obj.traits?.some((t: ParsedTrait) => t.name === name);
    const getTraitConfig = (name: string) =>
      obj.traits?.find((t: ParsedTrait) => t.name === name)?.config || {};

    // --- Trait Visual System: compose PBR material from traits ---
    const traitNames = (obj.traits || []).map((t: ParsedTrait) => t.name);
    const composedProps: R3FMaterialProps =
      traitNames.length > 0 ? this.traitCompositor.compose(traitNames, {}) : {};

    // Apply named material preset (e.g., material: "glass")
    const namedMaterial = obj.properties?.material as string | undefined;
    const presetProps =
      namedMaterial && MATERIAL_PRESETS[namedMaterial] ? MATERIAL_PRESETS[namedMaterial] : {};

    // Merge: defaults → preset → compositor (traits override preset)
    const materialProps: Record<string, unknown> = {
      color: new THREE.Color(composedProps.color || color),
      metalness: composedProps.metalness ?? presetProps.metalness ?? 0.3,
      roughness: composedProps.roughness ?? presetProps.roughness ?? 0.7,
    };

    // Emissive
    if (composedProps.emissive || presetProps.emissiveIntensity) {
      materialProps.emissive = new THREE.Color(composedProps.emissive || color);
      materialProps.emissiveIntensity =
        composedProps.emissiveIntensity ?? presetProps.emissiveIntensity ?? 0.5;
    }

    // Transparency
    if (
      composedProps.opacity !== undefined ||
      composedProps.transparent ||
      presetProps.transparent
    ) {
      materialProps.transparent = true;
      materialProps.opacity = composedProps.opacity ?? presetProps.opacity ?? 0.7;
    }

    // Advanced PBR properties from compositor or preset
    if (composedProps.envMapIntensity ?? presetProps.envMapIntensity) {
      materialProps.envMapIntensity = composedProps.envMapIntensity ?? presetProps.envMapIntensity;
    }
    if (composedProps.clearcoat ?? presetProps.clearcoat) {
      materialProps.clearcoat = composedProps.clearcoat ?? presetProps.clearcoat;
    }
    if (composedProps.clearcoatRoughness ?? presetProps.clearcoatRoughness) {
      materialProps.clearcoatRoughness =
        composedProps.clearcoatRoughness ?? presetProps.clearcoatRoughness;
    }
    if (composedProps.transmission ?? presetProps.transmission) {
      materialProps.transmission = composedProps.transmission ?? presetProps.transmission;
    }
    if (composedProps.ior ?? presetProps.ior) {
      materialProps.ior = composedProps.ior ?? presetProps.ior;
    }
    if (composedProps.thickness ?? presetProps.thickness) {
      materialProps.thickness = composedProps.thickness ?? presetProps.thickness;
    }
    if (composedProps.iridescence ?? presetProps.iridescence) {
      materialProps.iridescence = composedProps.iridescence ?? presetProps.iridescence;
    }
    if (composedProps.iridescenceIOR ?? presetProps.iridescenceIOR) {
      materialProps.iridescenceIOR = composedProps.iridescenceIOR ?? presetProps.iridescenceIOR;
    }
    if (presetProps.wireframe) {
      materialProps.wireframe = true;
    }

    // Use MeshPhysicalMaterial for advanced PBR, MeshStandardMaterial for basic
    const needsPhysical =
      materialProps.clearcoat ||
      materialProps.transmission ||
      materialProps.iridescence ||
      materialProps.ior;
    const material = needsPhysical
      ? new THREE.MeshPhysicalMaterial(materialProps as DynamicMaterialProps)
      : new THREE.MeshStandardMaterial(materialProps as DynamicMaterialProps);

    // Legacy fallback: apply visual traits directly if compositor returned empty
    // (preserves backward compatibility when visual registry has no presets loaded)
    if (Object.keys(composedProps).length === 0) {
      if (hasTrait('glowing') || hasTrait('emissive')) {
        const glowConfig = getTraitConfig('glowing') || getTraitConfig('emissive');
        // @ts-expect-error - TS2345 structural type mismatch
        material.emissive = new THREE.Color(color);
        material.emissiveIntensity = (glowConfig.intensity as number) ?? 0.5;
      }
      if (hasTrait('transparent')) {
        const transparentConfig = getTraitConfig('transparent');
        material.transparent = true;
        material.opacity = (transparentConfig.opacity as number) ?? obj.properties?.opacity ?? 0.7;
      }
    }

    const mesh = new THREE.Mesh(geometry, material);

    // Position, rotation, scale
    mesh.position.set(obj.position.x, obj.position.y, obj.position.z);
    turn(mesh, obj.rotation);
    mesh.scale.set(obj.scale?.x || 1, obj.scale?.y || 1, obj.scale?.z || 1);

    mesh.name = obj.id;
    mesh.userData = { holoObject: obj };
    mesh.visible = obj.written?.visible !== false;

    this.holderOf(obj).add(mesh);
    this.objectMap.set(obj.id, mesh);

    // Legacy physics integration (for basic physics without TraitSystem)
    // Note: PhysicsTrait handler will override this with proper config if registered
    if (hasTrait('physics') || hasTrait('gravity')) {
      const shapeType =
        type === 'sphere' || type === 'orb'
          ? 'sphere'
          : type === 'plane' || type === 'floor'
            ? 'plane'
            : 'box';
      const mass = hasTrait('static') || type === 'plane' || type === 'floor' ? 0 : 1;
      this.physicsWorld.addBody(obj.id, mesh, shapeType, mass);
    }

    // Apply traits via TraitSystem with proper configs
    if (obj.traits && Array.isArray(obj.traits)) {
      for (const trait of obj.traits as ParsedTrait[]) {
        // Pass the trait's config to the handler
        this.traitSystem.apply(mesh, trait.name, trait.config);
      }
    }
  }

  /**
   * Load a GLB/GLTF model
   */
  private loadModel(obj: ParsedObject): void {
    const loader = new GLTFLoader();
    const modelPath = obj.model || obj.properties?.model;

    if (!modelPath) {
      console.warn(`No model path specified for object ${obj.id}`);
      return;
    }

    loader.load(
      // @ts-expect-error - TS2345 structural type mismatch
      modelPath,
      (gltf) => {
        const model = gltf.scene;

        // Position, rotation, scale
        model.position.set(obj.position?.x || 0, obj.position?.y || 0, obj.position?.z || 0);
        turn(model, obj.rotation);

        model.scale.set(obj.scale?.x || 1, obj.scale?.y || 1, obj.scale?.z || 1);
        model.visible = obj.written?.visible !== false;

        model.name = obj.id;
        model.userData = { holoObject: obj };

        // Apply color tint if specified - BUT preserve textured materials
        // GLB models with proper textures (eyes, mouth, skin) should NOT be overridden
        // Only apply to materials without texture maps
        if (obj.color) {
          const targetColor = new THREE.Color(obj.color);

          let coloredCount = 0;
          let skippedCount = 0;

          model.traverse((child: THREE.Object3D) => {
            const mesh = child as THREE.Mesh;
            if ((mesh.isMesh || (child as THREE.SkinnedMesh).isSkinnedMesh) && mesh.material) {
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

              const newMaterials = materials.map((mat: THREE.Material) => {
                // Skip materials that have texture maps - they have proper artwork
                const stdMat = mat as THREE.MeshStandardMaterial;
                const hasTexture =
                  stdMat.map ||
                  stdMat.normalMap ||
                  stdMat.roughnessMap ||
                  stdMat.metalnessMap ||
                  stdMat.aoMap ||
                  stdMat.emissiveMap;

                if (hasTexture) {
                  skippedCount++;
                  return mat; // Keep original material with textures
                }

                // Only tint solid-color materials (no textures)
                const clonedMat = stdMat.clone();
                if (clonedMat.color) {
                  clonedMat.color.copy(targetColor);
                  coloredCount++;
                }
                return clonedMat;
              });

              mesh.material = Array.isArray(mesh.material) ? newMaterials : newMaterials[0];
            }
          });
        }

        // Detect and log skeleton/bone structure
        let skeletonFound = false;
        let boneCount = 0;
        const boneNames: string[] = [];

        model.traverse((child: THREE.Object3D) => {
          const bone = child as THREE.Bone;
          const skinnedMesh = child as THREE.SkinnedMesh;
          if (bone.isBone) {
            boneCount++;
            boneNames.push(child.name);
          }
          if (skinnedMesh.isSkinnedMesh) {
            skeletonFound = true;
          }
        });

        if (skeletonFound) {
          // Store skeleton info for potential IK or retargeting
          asModelExt(model)._skeletonInfo = {
            type: obj.skeleton || 'humanoid',
            boneCount,
            boneNames,
            autoDetected: true,
          };
        }

        // Play animations if available
        if (gltf.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(model);

          // Check for directive-based action sequences
          if (obj.actions && Array.isArray(obj.actions) && obj.actions.length > 0) {
            // Setup directive state
            const directiveState: DirectiveState = {
              actions: obj.actions,
              currentIndex: 0,
              currentReps: 0,
              isResting: false,
              restEndTime: 0,
              loop: obj.directiveLoop !== false, // Default to true
              mixer: mixer,
              model: model,
              gltf: gltf,
            };

            // Start the first action
            this.startDirectiveAction(directiveState);
            this.directiveObjects.push(directiveState);

            // Store mixer for animation updates
            asModelExt(model)._mixer = mixer;
            this.animationMixers.push(mixer);
          }
          // Check if a specific animation was requested (simple mode)
          else if (obj.animation) {
            const requestedAnimation = obj.animation;
            const shouldLoop = obj.animationLoop !== false; // Default to true
            const reps = obj.reps; // Optional rep count

            // Find and play the specific animation
            const clip =
              gltf.animations.find((a) =>
                a.name.toLowerCase().includes(requestedAnimation.toLowerCase())
              ) || gltf.animations[0];

            if (clip) {
              const action = mixer.clipAction(clip);

              if (reps && reps > 0) {
                // Rep-based animation with rest

                action.setLoop(THREE.LoopRepeat, reps);
                action.clampWhenFinished = true;

                // Setup simple directive for single animation with reps
                const simpleDirective: DirectiveState = {
                  actions: [
                    { animation: requestedAnimation, reps: reps },
                    { rest: obj.restTime || 3 },
                  ],
                  currentIndex: 0,
                  currentReps: 0,
                  isResting: false,
                  restEndTime: 0,
                  loop: obj.directiveLoop !== false,
                  mixer: mixer,
                  model: model,
                  gltf: gltf,
                };
                this.startDirectiveAction(simpleDirective);
                this.directiveObjects.push(simpleDirective);
              } else {
                // Simple infinite loop
                action.setLoop(shouldLoop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
                action.play();
              }
            }

            // Store mixer for animation updates
            asModelExt(model)._mixer = mixer;
            this.animationMixers.push(mixer);
          } else {
            // Play ALL animations (default behavior)
            for (const clip of gltf.animations) {
              const action = mixer.clipAction(clip);
              action.play();
            }

            // Store mixer for animation updates
            asModelExt(model)._mixer = mixer;
            this.animationMixers.push(mixer);
          }
        } else {
          // No embedded animations - use procedural skeleton animation if skeleton exists
          const skeletonInfo = asModelExt(model)._skeletonInfo;

          if (skeletonInfo && skeletonInfo.boneCount > 0) {
            // Has skeleton - use bone-based procedural animation

            // Find the SkinnedMesh and its bones
            let skinnedMesh: THREE.SkinnedMesh | null = null;
            model.traverse((child: THREE.Object3D) => {
              const sm = child as THREE.SkinnedMesh;
              if (sm.isSkinnedMesh && sm.skeleton) {
                skinnedMesh = sm;
              }
            });

            if (skinnedMesh && (skinnedMesh as THREE.SkinnedMesh).skeleton) {
              const skeleton = (skinnedMesh as THREE.SkinnedMesh).skeleton;
              const bones = skeleton.bones;

              // Store original bone rotations
              const originalRotations: THREE.Quaternion[] = [];
              for (const bone of bones) {
                originalRotations.push(bone.quaternion.clone());
              }

              asModelExt(model)._proceduralSkeleton = {
                mesh: skinnedMesh,
                skeleton: skeleton,
                bones: bones,
                originalRotations: originalRotations,
                phase: Math.random() * Math.PI * 2,
                animationType: obj.animation || 'idle', // Use animation property to select type
              };

              asModelExt(model)._isProceduralSkeletonAnimated = true;
              this.proceduralAnimatedObjects.push(model);
            }
          } else {
            // No skeleton - simple breathing animation on whole model

            const baseScale = model.scale.clone();
            asModelExt(model)._breathePhase = Math.random() * Math.PI * 2; // Random start phase
            asModelExt(model)._baseScale = baseScale;
            asModelExt(model)._isProceduralAnimated = true;
            this.proceduralAnimatedObjects.push(model);
          }
        }

        // Setup patrol if specified
        if (obj.patrol && Array.isArray(obj.patrol) && obj.patrol.length > 1) {
          asModelExt(model)._patrol = {
            waypoints: obj.patrol.map((p: number[]) => new THREE.Vector3(p[0], p[1], p[2])),
            currentIndex: 0,
            speed: obj.patrolSpeed || 1.0,
            // @ts-expect-error - TS2353 structural type mismatch
            startPosition: new THREE.Vector3(
              obj.position?.x || 0,
              obj.position?.y || 0,
              obj.position?.z || 0
            ),
          };
          this.patrollingObjects.push(model);
        }

        this.holderOf(obj).add(model);
        this.objectMap.set(obj.id, model);
        this.takeOver(obj.id, model);
      },
      (_progress) => {
        // Progress callback
      },
      (error) => {
        console.error(`Failed to load model ${modelPath}:`, error);
        // Create placeholder
        const placeholder = new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 16, 16),
          new THREE.MeshStandardMaterial({ color: 0xff0000 })
        );
        placeholder.position.set(obj.position?.x || 0, obj.position?.y || 0, obj.position?.z || 0);
        placeholder.name = obj.id;
        placeholder.userData = { holoObject: obj };
        this.holderOf(obj).add(placeholder);
        this.objectMap.set(obj.id, placeholder);
        this.takeOver(obj.id, placeholder);
      }
    );
  }

  private createUIComponent(obj: ParsedObject): void {
    const type = obj.type.replace('ui-', '');

    switch (type) {
      case 'monaco-editor':
        this.createMonacoEditor(obj);
        break;
      case '3d-viewport':
        this.create3DViewport(obj);
        break;
      case 'button':
        this.createButton(obj);
        break;
      case 'text':
        this.createText(obj);
        break;
      case 'input':
        this.createInput(obj);
        break;
      case 'chat':
        this.createChatPanel(obj);
        break;
      case 'list':
        this.createList(obj);
        break;
      case 'properties':
        this.createPropertiesPanel(obj);
        break;
      case 'error-list':
        this.createErrorList(obj);
        break;
      default:
        console.warn(`Unknown UI component: ${type}`);
    }
  }

  private createMonacoEditor(obj: ParsedObject): void {
    if (!this.config.features?.monaco) {
      console.warn('Monaco editor feature not enabled');
      return;
    }

    const container = document.createElement('div');
    container.id = `monaco-${obj.id}`;
    container.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: ${(obj.scale?.x || 1) * 200}px;
      height: ${(obj.scale?.y || 1) * 200}px;
      background: #1e1e1e;
      border-radius: 8px;
      overflow: hidden;
      z-index: 10;
    `;

    (this.config.container || document.body).appendChild(container);

    // Load Monaco asynchronously
    this.loadMonaco(container, obj);

    this.uiComponents.set(obj.id, {
      element: container,
      type: 'monaco-editor',
      dispose: () => container.remove(),
    });
  }

  private async loadMonaco(container: HTMLElement, obj: ParsedObject): Promise<void> {
    // Dynamic import of Monaco - use string variable to prevent TypeScript module resolution
    try {
      const monacoPath = 'monaco-editor';

      const monaco = await import(/* webpackIgnore: true */ monacoPath);

      const editor = monaco.editor.create(container, {
        value: this.resolveStateRef(obj.metadata?.value as string) || '',
        language: (obj.metadata?.language as string) || 'holo',
        theme: 'vs-dark',
        minimap: { enabled: false },
        fontSize: 14,
        automaticLayout: true,
      });

      // Bind to state
      if (obj.metadata?.on_change) {
        editor.onDidChangeModelContent(() => {
          const value = editor.getValue();
          this.executeHandler(obj.metadata.on_change as string, { value });
        });
      }

      // Store reference
      (this.uiComponents.get(obj.id) as { editor?: unknown }).editor = editor;
    } catch (_e) {
      console.warn('Monaco editor not available, using textarea fallback');
      const textarea = document.createElement('textarea');
      textarea.value = this.resolveStateRef(obj.metadata?.value as string) || '';
      textarea.style.cssText =
        'width: 100%; height: 100%; background: #1e1e1e; color: #d4d4d4; border: none; padding: 8px; font-family: monospace;';
      container.appendChild(textarea);
    }
  }

  private create3DViewport(obj: ParsedObject): void {
    // Create a secondary renderer for the preview
    const container = document.createElement('div');
    container.id = `viewport-${obj.id}`;
    container.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: ${(obj.scale?.x || 1) * 200}px;
      height: ${(obj.scale?.y || 1) * 200}px;
      background: #0a0a0f;
      border-radius: 8px;
      overflow: hidden;
      z-index: 5;
    `;

    (this.config.container || document.body).appendChild(container);

    // Mini renderer for preview
    const previewRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    previewRenderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(previewRenderer.domElement);

    const previewScene = new THREE.Scene();
    previewScene.background = new THREE.Color(0x0a0a0f);

    const previewCamera = new THREE.PerspectiveCamera(
      75,
      container.clientWidth / container.clientHeight,
      0.1,
      100
    );
    previewCamera.position.set(0, 2, 5);

    // Grid
    if (obj.properties?.show_grid) {
      previewScene.add(new THREE.GridHelper(10, 10, 0x444444, 0x222222));
    }

    // Axes
    if (obj.properties?.show_axes) {
      previewScene.add(new THREE.AxesHelper(2));
    }

    // Lighting
    previewScene.add(new THREE.AmbientLight(0x404040, 0.5));
    previewScene.add(new THREE.DirectionalLight(0xffffff, 0.8));

    this.uiComponents.set(obj.id, {
      element: container,
      type: '3d-viewport',
      renderer: previewRenderer,
      scene: previewScene,
      camera: previewCamera,
      dispose: () => {
        previewRenderer.dispose();
        container.remove();
      },
    });
  }

  private createButton(obj: ParsedObject): void {
    const button = document.createElement('button');
    button.id = `btn-${obj.id}`;
    // @ts-expect-error - TS2322 structural type mismatch
    button.textContent = obj.properties?.label || 'Button';
    button.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      padding: 8px 16px;
      background: ${obj.properties?.color || '#00d4ff'};
      color: white;
      border: none;
      border-radius: 6px;
      font-size: 14px;
      cursor: pointer;
      z-index: 20;
    `;

    if (obj.properties?.on_click) {
      // @ts-expect-error - TS18048 structural type mismatch
      button.onclick = () => this.executeHandler(obj.properties.on_click, {});
    }

    (this.config.container || document.body).appendChild(button);
    this.uiComponents.set(obj.id, {
      element: button,
      type: 'button',
      dispose: () => button.remove(),
    });
  }

  private createText(obj: ParsedObject): void {
    const text = document.createElement('div');
    text.id = `text-${obj.id}`;
    text.textContent = this.resolveStateRef(obj.properties?.text) || '';
    text.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      color: ${obj.properties?.color || '#ffffff'};
      font-size: ${obj.properties?.font_size || 16}px;
      z-index: 15;
    `;

    (this.config.container || document.body).appendChild(text);
    this.uiComponents.set(obj.id, {
      element: text,
      type: 'text',
      dispose: () => text.remove(),
    });
  }

  private createInput(obj: ParsedObject): void {
    const input = document.createElement('input');
    input.id = `input-${obj.id}`;
    input.type = 'text';
    // @ts-expect-error - TS2322 structural type mismatch
    input.placeholder = obj.properties?.placeholder || '';
    input.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: ${(obj.scale?.x || 1) * 150}px;
      padding: 8px;
      background: #1a1a2e;
      color: #ffffff;
      border: 1px solid #333;
      border-radius: 6px;
      z-index: 20;
    `;

    if (obj.properties?.on_submit) {
      input.onkeydown = (e) => {
        if (e.key === 'Enter') {
          // @ts-expect-error - TS18048 structural type mismatch
          this.executeHandler(obj.properties.on_submit, { value: input.value });
          input.value = '';
        }
      };
    }

    (this.config.container || document.body).appendChild(input);
    this.uiComponents.set(obj.id, {
      element: input,
      type: 'input',
      dispose: () => input.remove(),
    });
  }

  private createChatPanel(obj: ParsedObject): void {
    const container = document.createElement('div');
    container.id = `chat-${obj.id}`;
    container.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: ${(obj.scale?.x || 1) * 200}px;
      height: ${(obj.scale?.y || 1) * 200}px;
      background: #1a1a2e;
      border-radius: 8px;
      overflow-y: auto;
      padding: 8px;
      z-index: 15;
    `;

    (this.config.container || document.body).appendChild(container);
    this.uiComponents.set(obj.id, {
      element: container,
      type: 'chat',
      messages: [],
      addMessage: (role: string, content: string) => {
        const msg = document.createElement('div');
        msg.style.cssText = `
          padding: 6px 10px;
          margin: 4px 0;
          border-radius: 6px;
          background: ${role === 'user' ? '#00d4ff22' : '#ffd70022'};
          color: #e0e0e0;
          font-size: 13px;
        `;
        msg.textContent = content;
        container.appendChild(msg);
        container.scrollTop = container.scrollHeight;
      },
      dispose: () => container.remove(),
    });
  }

  private createList(obj: ParsedObject): void {
    const list = document.createElement('div');
    list.id = `list-${obj.id}`;
    list.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: ${(obj.scale?.x || 1) * 150}px;
      max-height: ${(obj.scale?.y || 1) * 200}px;
      background: #1a1a2e;
      border-radius: 8px;
      overflow-y: auto;
      z-index: 15;
    `;

    (this.config.container || document.body).appendChild(list);
    this.uiComponents.set(obj.id, {
      element: list,
      type: 'list',
      dispose: () => list.remove(),
    });
  }

  private createPropertiesPanel(obj: ParsedObject): void {
    const panel = document.createElement('div');
    panel.id = `props-${obj.id}`;
    panel.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: 180px;
      background: #1a1a2e;
      border-radius: 8px;
      padding: 8px;
      z-index: 15;
    `;
    panel.innerHTML =
      '<div style="color:#00d4ff;font-size:12px;margin-bottom:8px;">Properties</div>';

    (this.config.container || document.body).appendChild(panel);
    this.uiComponents.set(obj.id, {
      element: panel,
      type: 'properties',
      dispose: () => panel.remove(),
    });
  }

  private createErrorList(obj: ParsedObject): void {
    const container = document.createElement('div');
    container.id = `errors-${obj.id}`;
    container.style.cssText = `
      position: absolute;
      left: ${this.worldToScreenX(obj.position.x)}px;
      top: ${this.worldToScreenY(obj.position.y)}px;
      width: ${(obj.scale?.x || 1) * 200}px;
      background: #2a1a1a;
      border-radius: 6px;
      padding: 6px;
      color: #ff6666;
      font-size: 12px;
      z-index: 20;
    `;

    (this.config.container || document.body).appendChild(container);
    this.uiComponents.set(obj.id, {
      element: container,
      type: 'error-list',
      dispose: () => container.remove(),
    });
  }

  private worldToScreenX(worldX: number): number {
    // Simple mapping - would need proper projection for 3D UI
    return (this.config.container?.clientWidth || window.innerWidth) / 2 + worldX * 100;
  }

  private worldToScreenY(worldY: number): number {
    return (this.config.container?.clientHeight || window.innerHeight) / 2 - worldY * 100;
  }

  private resolveStateRef(value: unknown): string {
    if (isStateRef(value)) {
      const path = value.__stateRef;
      return (this.getStatePath(path) as string) || '';
    }
    return value as string;
  }

  private getStatePath(path: string): unknown {
    const keys = path.split('.');
    let current: unknown = this.state;
    for (const key of keys) {
      if (current === undefined || current === null) return undefined;
      current = readKey(Object(current), key);
    }
    return current;
  }

  private executeHandler(handler: unknown, _event: Record<string, unknown>): void {
    if (isHandlerCall(handler)) {
      const call = handler.__call;
      this.executeAction(call.name, ...call.args);
    } else if (typeof handler === 'string') {
      // Direct action name
      this.executeAction(handler);
    }
  }

  /**
   * Runs a handler for its event. Handlers that set each other off without end are stopped, and so
   * is everything they still had to set off.
   */
  private answer(handler: ActionDefinition, args: unknown[]): void {
    if (this.answersStopped) return;
    if (this.answersDeep >= MAX_ANSWERS_DEEP) {
      this.answersStopped = true;
      console.warn(
        `[HoloScript] Handlers set each other off more than ${MAX_ANSWERS_DEEP} deep and were stopped, at "${handler.name}"`
      );
      return;
    }
    this.answersDeep++;
    try {
      this.runAction(handler, args);
    } finally {
      if (--this.answersDeep === 0) this.answersStopped = false;
    }
  }

  private runAction(action: ActionDefinition, args: unknown[]): unknown {
    // Create execution context
    const context: ActionContext & { [SELF]?: string } = this.createActionContext();
    if (action.self) context[SELF] = action.self;

    // Bind parameters
    const params: Record<string, unknown> = {};
    action.params.forEach((param, i) => {
      params[param] = args[i];
    });

    // Execute body (simple interpreter)
    return this.runSteps(action.body, { ...context, ...params }).value;
  }

  private createActionContext(): ActionContext {
    return {
      state: this.state,
      setState: this.setState.bind(this),
      emit: emit,
      parse_holo: (code: string) => {
        try {
          const result = loadComposition(code, 'holo');
          return { success: true, ast: result };
        } catch (e: unknown) {
          const message = e instanceof Error ? e.message : String(e);
          return { success: false, errors: [message] };
        }
      },
      render_to_preview: (viewportId: string, ast: LoadedComposition) => {
        const viewport = this.uiComponents.get(viewportId);
        if (viewport && viewport.type === '3d-viewport') {
          // Clear existing preview objects
          const previewGroup = viewport.previewGroup as THREE.Group;
          if (previewGroup) {
            while (previewGroup.children.length > 0) {
              previewGroup.remove(previewGroup.children[0]);
            }
            // Rebuild from AST - create simple preview meshes
            if (ast?.objects) {
              for (const obj of ast.objects) {
                const geometry = this.createGeometryForType(obj.type || 'sphere');
                const material = new THREE.MeshStandardMaterial({ color: 0x00ffff });
                const mesh = new THREE.Mesh(geometry, material);
                if (obj.position) {
                  // @ts-expect-error - TS2352 structural type mismatch
                  const pos = obj.position as [number, number, number];
                  mesh.position.set(pos[0], pos[1], pos[2]);
                }
                previewGroup.add(mesh);
              }
            }
          }
        }
      },
      format_holoscript: (code: string) => {
        // Basic formatting: normalize whitespace and indentation
        const lines = code.split('\n');
        const formatted: string[] = [];
        let indent = 0;

        for (let line of lines) {
          line = line.trim();
          if (!line) {
            formatted.push('');
            continue;
          }

          // Decrease indent for closing braces
          if (line.startsWith('}')) indent = Math.max(0, indent - 1);

          formatted.push('  '.repeat(indent) + line);

          // Increase indent for opening braces
          if (line.endsWith('{')) indent++;
        }

        return formatted.join('\n');
      },
      lint_holoscript: (code: string) => {
        // Basic linting checks
        const issues: { line: number; message: string; severity: string }[] = [];
        const lines = code.split('\n');

        let braceCount = 0;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];

          // Check brace balance
          braceCount += (line.match(/\{/g) || []).length;
          braceCount -= (line.match(/\}/g) || []).length;

          // Check for common typos
          if (/\bspher\b/.test(line)) {
            issues.push({
              line: i + 1,
              message: "Typo: 'spher' should be 'sphere'",
              severity: 'error',
            });
          }
          if (/\bpostition\b/i.test(line)) {
            issues.push({
              line: i + 1,
              message: "Typo: 'postition' should be 'position'",
              severity: 'error',
            });
          }

          // Check for empty blocks
          if (/\{\s*\}/.test(line)) {
            issues.push({ line: i + 1, message: 'Empty block detected', severity: 'warning' });
          }
        }

        if (braceCount !== 0) {
          issues.push({ line: lines.length, message: 'Unbalanced braces', severity: 'error' });
        }

        return issues;
      },
      get_fps: () => this.currentFps,
      get_entities: () => Array.from(this.objectMap.keys()),
      now: () => performance.now(),
    };
  }

  /** Runs steps in order, until one of them, however deep inside it, returns. */
  private runSteps(body: unknown, context: Record<string, unknown>): StepResult {
    let last: StepResult = { value: undefined, returned: false };
    for (const stmt of Array.isArray(body) ? body : [body]) {
      last = this.executeStatement(stmt, context);
      if (last.returned) break;
    }
    return last;
  }

  private executeStatement(stmt: unknown, context: Record<string, unknown>): StepResult {
    const type = (stmt as Record<string, unknown> | null | undefined)?.type;
    const s = stmt as Record<string, unknown>;
    switch (type) {
      case 'ReturnStatement':
        return { value: this.evaluateExpression(s.value, context), returned: true };
      case 'IfStatement':
        return this.runSteps(
          this.evaluateExpression(s.condition, context) ? s.consequent : s.alternate,
          context
        );
      case 'ForStatement':
        return this.executeForStatement(s, context);
      case 'WhileStatement':
        return this.repeat(s.condition, s.body, undefined, context);
      case 'ClassicForStatement':
        this.executeStatement(s.init, context);
        return this.repeat(s.test ?? true, s.body, s.update, context);
      default:
        return { value: this.executeSimpleStatement(stmt, context), returned: false };
    }
  }

  private executeSimpleStatement(stmt: unknown, context: Record<string, unknown>): unknown {
    if (!stmt || typeof stmt !== 'object') return undefined;

    const s = stmt as Record<string, unknown>;
    const type = s.type as string;

    switch (type) {
      case 'Assignment':
        return this.executeAssignment(s, context);

      case 'MethodCall':
        return this.executeMethodCall(s, context);

      case 'VariableDeclaration':
        context[s.name as string] = this.evaluateExpression(s.value, context);
        return undefined;

      case 'EmitStatement':
        const eventName = s.event as string;
        const data = this.evaluateExpression(s.data, context);
        emit(eventName, data);
        return undefined;

      case 'AnimateStatement':
        // Queue animation on target object
        const targetId = s.target as string;
        this.queueAnimation(targetId, s.properties as Record<string, unknown>);
        return undefined;

      case 'ExpressionStatement':
        return this.evaluateExpression(s.expression, context);

      default:
        console.warn('[HoloScript] Unhandled statement type:', type);
        return undefined;
    }
  }

  /** The dotted name of `a.b[c]`, with every index worked out once. Undefined for what is no place. */
  private pathOf(
    expr: Record<string, unknown>,
    context: Record<string, unknown>
  ): string | undefined {
    if (expr.type === 'Identifier') return expr.name as string;
    if (expr.type !== 'MemberExpression') return undefined;
    const parent = this.pathOf(expr.object as Record<string, unknown>, context);
    const key = expr.index ? this.evaluateExpression(expr.index, context) : expr.property;
    const isKey =
      typeof key === 'number'
        ? Number.isInteger(key) && key >= 0
        : typeof key === 'string' && key !== '' && !key.includes('.');
    return parent !== undefined && isKey ? `${parent}.${key}` : undefined;
  }

  /** The thing in the scene with this name. `this` is the one whose own steps are running. */
  private thingCalled(
    name: string,
    context: Record<string, unknown> & { [SELF]?: string }
  ): THREE.Object3D | undefined {
    const id = name === 'this' ? context[SELF] : name;
    return id === undefined ? undefined : this.objectMap.get(id);
  }

  /** The one place a change goes to: in the state, a local name, inside a local value, or on a thing. */
  private placeToWrite(
    path: string | undefined,
    context: Record<string, unknown>
  ): Place | undefined {
    const [root, ...keys] = path?.split('.') ?? [];
    if (!root || [root, ...keys].some((key) => SHARED_NAMES.has(key))) return undefined;
    const inner = keys.join('.');
    if (!inner) {
      return {
        read: () => this.evaluateExpression({ type: 'Identifier', name: root }, context),
        write: (value) => void (context[root] = value),
      };
    }
    if (root === 'state') {
      return {
        read: () => this.getStatePath(inner),
        write: (value) => this.setState(inner, value),
      };
    }
    if (Object.hasOwn(context, root)) {
      const last = keys.pop()!;
      const holder = keys.reduce(
        (value, key) => (isHolder(value) ? readKey(value, key) : undefined),
        context[root]
      );
      if (!isHolder(holder)) return undefined;
      return {
        read: () => readKey(holder, last),
        write: (value) => void ((holder as Record<string, unknown>)[last] = value),
      };
    }
    const thing = this.thingCalled(root, context);
    return (
      thing && {
        read: () => this.readObjectProperty(thing, inner),
        write: (value) => this.setProperty(thing, inner, value),
      }
    );
  }

  private executeAssignment(
    stmt: Record<string, unknown>,
    context: Record<string, unknown>
  ): unknown {
    const path = stmt.place
      ? this.pathOf(stmt.place as Record<string, unknown>, context)
      : (stmt.target as string);
    const place = this.placeToWrite(path, context);
    if (!place) {
      console.error('[HoloScript] This is not an item that can be changed:', stmt.target);
      return undefined;
    }
    const operator = stmt.operator as string;
    const value = this.evaluateExpression(stmt.value, context);
    const next = operator === '=' ? value : this.applyAssignment(operator, place.read(), value);
    place.write(next);
    return next;
  }

  /** What `=`, `+=`, `-=`, `*=` or `/=` makes of the value there now and the one written. */
  private applyAssignment(operator: string, current: unknown, value: unknown): unknown {
    return /^[-+*/]=$/.test(operator) ? this.evaluateBinaryOp(operator[0], current, value) : value;
  }

  /** `a.b.c`, as a name; undefined for anything that is not names joined by dots. */
  private nameOf(expr: unknown): string | undefined {
    const e = expr as Record<string, unknown> | undefined;
    if (e?.type === 'Identifier') return e.name as string;
    if (e?.type !== 'MemberExpression' || e.computed) return undefined;
    const object = this.nameOf(e.object);
    return object === undefined ? undefined : `${object}.${e.property}`;
  }

  /** `name(...)` runs the action of that name, or a function that every action is given. */
  private executeCall(expr: Record<string, unknown>, context: Record<string, unknown>): unknown {
    const callee = expr.callee as Record<string, unknown>;
    if (callee.type === 'MemberExpression') {
      const place = this.placeInState(callee.object as Record<string, unknown>, context);
      const value =
        place === undefined
          ? this.evaluateExpression(callee.object, context)
          : this.getStatePath(place);
      const key = String(
        callee.index ? this.evaluateExpression(callee.index, context) : callee.property
      );
      const run = this.callOf(value, key);
      if (run) {
        const args = ((expr.arguments as unknown[]) ?? []).map((arg) =>
          this.evaluateExpression(arg, context)
        );
        const result = this.attempt(key, () => run.apply(value, args));
        if (place !== undefined && CHANGES_LIST.has(key)) this.setState(place, value);
        return result;
      }
    }
    const name = this.nameOf(callee) ?? '';
    const dot = name.lastIndexOf('.');
    if (dot < 0 && !this.composition?.logic.actions.has(name)) {
      const given = Object.hasOwn(context, name) ? context[name] : everyday(name);
      if (typeof given === 'function') {
        return given(
          ...((expr.arguments as unknown[]) ?? []).map((arg) =>
            this.evaluateExpression(arg, context)
          )
        );
      }
    }
    const object = dot < 0 ? undefined : name.slice(0, dot);
    return this.executeMethodCall(
      { object, method: name.slice(dot + 1), arguments: expr.arguments },
      context
    );
  }

  /** The function that `value.key(...)` runs, or undefined when `value` has none of that name. */
  private callOf(value: unknown, key: string): ((...args: unknown[]) => unknown) | undefined {
    const own = ownCall(value, key);
    if (own) return own;
    if (!isHolder(value)) return undefined;
    if (Array.isArray(value) && LIST_CALLS_WITH_FUNCTION.has(key)) {
      return (use, ...rest) => {
        if (typeof use !== 'function') throw new Error('it needs a function, such as x => x + 1');
        // The list as it stood at the start, whatever the function does to it.
        const items = [...value] as unknown as Record<string, (...args: unknown[]) => unknown>;
        return items[key](use, ...rest);
      };
    }
    // What else every list has is refused; `sort`, for one, would put 10 before 9.
    if (Array.isArray(value) && !Object.hasOwn(value, key)) return undefined;
    const kept = readKey(value, key);
    return typeof kept === 'function' ? (kept as (...args: unknown[]) => unknown) : undefined;
  }

  /** Runs a call. One that fails is named and gives nothing, so the scene goes on. */
  private attempt(name: string, run: () => unknown): unknown {
    if (this.callsDeep >= MAX_CALLS_DEEP) throw new Error('a function calls itself without an end');
    this.callsDeep++;
    try {
      return run();
    } catch (error) {
      if (this.callsDeep > 1) throw error;
      if (this.readout) {
        this.readout.missing = true;
        return undefined;
      }
      const why = error instanceof Error ? error.message : String(error);
      console.error(`[HoloScript] '${name}' could not be done: ${why}`);
      return undefined;
    } finally {
      this.callsDeep--;
    }
  }

  /** The function `x => ...` as a value. Its own names are its own; the rest are those around it. */
  private makeFunction(
    expr: Record<string, unknown>,
    outer: Record<string, unknown>
  ): (...args: unknown[]) => unknown {
    return (...args) => {
      const own: Record<PropertyKey, unknown> = {};
      (expr.parameters as string[]).forEach((name, i) => (own[name] = args[i]));
      const holderOf = (key: PropertyKey) =>
        (Object.hasOwn(own, key) ? own : outer) as Record<PropertyKey, unknown>;
      const inside = new Proxy(own, {
        get: (_, key) => holderOf(key)[key],
        set: (_, key, value) => {
          holderOf(key)[key] = value;
          return true;
        },
        getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(holderOf(key), key),
      });
      return this.attempt('=>', () => this.evaluateExpression(expr.body, inside));
    };
  }

  /** The path in the state that a value is read from, or undefined when it is not from there. */
  private placeInState(
    expr: Record<string, unknown>,
    context: Record<string, unknown>
  ): string | undefined {
    let root = expr;
    while (root.type === 'MemberExpression') root = root.object as Record<string, unknown>;
    if (root.type !== 'Identifier') return undefined;
    const name = root.name as string;
    const isState = name === 'state' && context.state === this.state;
    if (!isState && (Object.hasOwn(context, name) || !Object.hasOwn(this.state, name))) {
      return undefined;
    }
    const path = this.pathOf(expr, context);
    return isState ? path?.split('.').slice(1).join('.') || undefined : path;
  }

  /** `x++` and `x--` give the value before the change; `++x` and `--x` the one after it. */
  private executeUpdate(expr: Record<string, unknown>, context: Record<string, unknown>): unknown {
    const argument = expr.argument as Record<string, unknown>;
    const place = this.placeToWrite(this.pathOf(argument, context), context);
    if (!place) {
      console.error('[HoloScript] This cannot be counted up or down');
      return undefined;
    }
    const before = Number(place.read());
    const after = expr.operator === '--' ? before - 1 : before + 1;
    place.write(after);
    return expr.prefix ? after : before;
  }

  private executeMethodCall(
    stmt: Record<string, unknown>,
    context: Record<string, unknown>
  ): unknown {
    const obj = stmt.object as string;
    const method = stmt.method as string;
    const args = ((stmt.arguments as unknown[]) || []).map((arg) =>
      this.evaluateExpression(arg, context)
    );

    // Handle built-in methods
    if (obj === 'audio') {
      if (method === 'play') {
        // Load and play audio
        const _audioPath = args[0] as string;

        return undefined;
      }
    }

    if (obj === 'scene') {
      if (method === 'transition') {
        const _config = args[0] as Record<string, unknown>;

        return undefined;
      }
    }

    if (obj === 'player') {
      if (method === 'teleportTo') {
        const pos = args[0] as number[];
        this.camera.position.set(pos[0], pos[1], pos[2]);
        return undefined;
      }
    }

    // Call action by name
    const action = this.composition?.logic.actions.get(method);
    // The parser's `door.open()` has no `type` here: it asks the door, not the action `open`.
    if (action && (!obj || stmt.type === 'MethodCall')) {
      return this.runAction(action, args);
    }

    if (!obj && (method === 'log' || method === 'print')) return console.log(...args);
    if (obj === 'console' && (method === 'log' || method === 'warn' || method === 'error')) {
      return console[method](...args);
    }

    if (this.readout) this.readout.missing = true;
    else console.warn('[HoloScript] Unknown method call:', obj, method);
    return undefined;
  }

  /** `for item in list`. */
  private executeForStatement(
    stmt: Record<string, unknown>,
    context: Record<string, unknown>
  ): StepResult {
    const list = this.evaluateExpression(stmt.iterable, context);
    let last: StepResult = { value: undefined, returned: false };
    if (!Array.isArray(list)) {
      console.warn('[HoloScript] A for loop needs a list to go through');
      return last;
    }
    for (const item of list) {
      context[stmt.variable as string] = item;
      last = this.runSteps(stmt.body, context);
      if (last.returned) break;
    }
    return last;
  }

  /** Runs `body`, then `update`, for as long as `test` holds, up to a limit that keeps the page alive. */
  private repeat(
    test: unknown,
    body: unknown,
    update: unknown,
    context: Record<string, unknown>
  ): StepResult {
    let last: StepResult = { value: undefined, returned: false };
    for (let turns = 0; this.evaluateExpression(test, context); turns++) {
      if (turns >= MAX_LOOP_TURNS) {
        console.warn('[HoloScript] Loop exceeded maximum iterations');
        break;
      }
      last = this.runSteps(body, context);
      if (last.returned) break;
      this.executeStatement(update, context);
    }
    return last;
  }

  private evaluateExpression(expr: unknown, context: Record<string, unknown>): unknown {
    if (expr === null || expr === undefined) return expr;

    // Primitive values
    if (typeof expr !== 'object') return expr;

    const e = expr as Record<string, unknown>;
    const type = e.type as string;

    switch (type) {
      case 'Identifier':
        const name = e.name as string;
        // Check context first, then state
        if (Object.hasOwn(context, name)) return context[name];
        if (Object.hasOwn(this.state, name)) return this.state[name];
        return this.thingCalled(name, context) ? undefined : everyday(name);

      case 'MemberExpression':
        // `door.position.x`, where the scene has a door and nothing nearer has its name
        const named = this.nameOf(e)?.split('.') ?? [];
        const thing = this.thingCalled(named[0], context);
        if (thing && !Object.hasOwn(context, named[0]) && !Object.hasOwn(this.state, named[0])) {
          return this.readObjectProperty(thing, named.slice(1).join('.'));
        }
        const obj = this.evaluateExpression(e.object, context);
        const prop = e.index
          ? String(this.evaluateExpression(e.index, context))
          : (e.property as string);
        if (obj && typeof obj === 'object') {
          return readKey(obj, prop);
        }
        // A text has a length, and its letters by number.
        if (typeof obj === 'string' && (prop === 'length' || /^\d+$/.test(prop))) {
          return (obj as unknown as Record<string, unknown>)[prop];
        }
        return undefined;

      case 'FunctionExpression':
        return this.makeFunction(e, context);

      case 'BinaryExpression':
        const left = this.evaluateExpression(e.left, context);
        // The right side may call an action, so it runs only when it is needed.
        if (e.operator === '&&' && !left) return left;
        if (e.operator === '||' && left) return left;
        if (e.operator === '??' && left !== null && left !== undefined) return left;
        const right = this.evaluateExpression(e.right, context);
        return this.evaluateBinaryOp(e.operator as string, left, right);

      case 'UnaryExpression':
        const arg = this.evaluateExpression(e.argument, context);
        if (e.operator === '!') return !arg;
        if (e.operator === '-') return -(arg as number);
        return arg;

      case 'CallExpression':
        // Handle function calls in expressions
        return e.callee ? this.executeCall(e, context) : this.executeMethodCall(e, context);

      case 'ConditionalExpression':
        return this.evaluateExpression(
          this.evaluateExpression(e.test, context) ? e.consequent : e.alternate,
          context
        );

      case 'UpdateExpression':
        return this.executeUpdate(e, context);

      case 'ArrayExpression':
        return ((e.elements as unknown[]) || []).map((el) => this.evaluateExpression(el, context));

      case 'ObjectExpression':
        const result: Record<string, unknown> = {};
        for (const prop of (e.properties as Array<{ key: string; value: unknown }>) || []) {
          result[prop.key] = this.evaluateExpression(prop.value, context);
        }
        return result;

      case 'Literal':
        return e.value;

      default:
        // Direct value object (e.g., from AST literal)
        if ('value' in e) return e.value;
        return undefined;
    }
  }

  private evaluateBinaryOp(op: string, left: unknown, right: unknown): unknown {
    // A panel that says "undefined m", or picks a word on a value that is not there, says too much.
    if (this.readout && NEEDS_BOTH.has(op) && [left, right].some(isNoValue)) {
      this.readout.missing = true;
    }
    switch (op) {
      case '+':
        return (left as number) + (right as number);
      case '-':
        return (left as number) - (right as number);
      case '*':
        return (left as number) * (right as number);
      case '/':
        return (left as number) / (right as number);
      case '%':
        return (left as number) % (right as number);
      case '<':
        return (left as number) < (right as number);
      case '>':
        return (left as number) > (right as number);
      case '<=':
        return (left as number) <= (right as number);
      case '>=':
        return (left as number) >= (right as number);
      case '==':
      case '===':
        return left === right;
      case '!=':
      case '!==':
        return left !== right;
      case '&&':
        return left && right;
      case '||':
        return left || right;
      case '??':
        return left ?? right;
      default:
        return undefined;
    }
  }

  /** What `updateObjectProperty` would change. */
  private readObjectProperty(obj: THREE.Object3D, propPath: string): unknown {
    const [part, axis] = propPath.split('.');
    if (part === 'scale') return obj.scale.x;
    if (part === 'visible') return obj.visible;
    if (LOOKS.has(propPath)) return this.readLook(obj, propPath);
    if ((part === 'position' || part === 'rotation') && /^[xyz]$/.test(axis ?? '')) {
      const now = obj[part][axis as 'x' | 'y' | 'z'];
      return part === 'rotation' ? inDegrees(now) : now;
    }
    if (propPath === 'position' || propPath === 'rotation') {
      const { x, y, z } = obj[propPath];
      return propPath === 'rotation' ? [x, y, z].map(inDegrees) : [x, y, z];
    }
    const changed = readKey(obj.userData, propPath);
    if (changed !== undefined) return changed;
    return propPath
      .split('.')
      .reduce(readPart, (obj.userData.holoObject as ParsedObject | undefined)?.written);
  }

  /** A colour reads as it was written, so `this.color == "#cc3333"` can ask for it. */
  private readLook(obj: THREE.Object3D, look: string): unknown {
    const said = readKey(obj.userData, look);
    if (said !== undefined) return said;
    const written = look === 'color' ? (obj.userData.holoObject as ParsedObject)?.color : undefined;
    if (written !== undefined) return written;
    return this.lookNow(obj, look);
  }

  private lookNow(obj: THREE.Object3D, look: string): unknown {
    const now = this.materialOf(obj)?.[look];
    return now instanceof THREE.Color ? `#${now.getHexString()}` : now;
  }

  private changeLook(obj: THREE.Object3D, look: string, value: unknown): void {
    const material = this.materialOf(obj);
    if (!material) return;
    const now = material[look];
    if (now instanceof THREE.Color) now.set(value as THREE.ColorRepresentation);
    else if (now !== undefined) material[look] = Number(value);
    if (look === 'opacity') material.transparent = Number(value) < 1;
    material.needsUpdate = true;
  }

  private materialOf(obj: THREE.Object3D): Record<string, unknown> | undefined {
    const { material } = obj as THREE.Mesh;
    return (Array.isArray(material) ? material[0] : material) as unknown as
      Record<string, unknown> | undefined;
  }

  private updateObjectProperty(obj: THREE.Object3D, propPath: string, value: unknown): void {
    // Handle common 3D object properties
    const parts = propPath.split('.');

    if (propPath === 'position' && isHolder(value)) {
      const { x, y, z } = extractPosition(value);
      obj.position.set(x, y, z);
    } else if (propPath === 'rotation' && isHolder(value)) {
      turn(obj, extractPosition(value));
    } else if (propPath === 'scale' && isHolder(value)) {
      const { x, y, z } = extractScale(value);
      obj.scale.set(x, y, z);
    } else if (parts[0] === 'position') {
      if (parts[1] === 'x') obj.position.x = value as number;
      else if (parts[1] === 'y') obj.position.y = value as number;
      else if (parts[1] === 'z') obj.position.z = value as number;
    } else if (parts[0] === 'rotation') {
      const radians = THREE.MathUtils.degToRad(value as number);
      if (parts[1] === 'x') obj.rotation.x = radians;
      else if (parts[1] === 'y') obj.rotation.y = radians;
      else if (parts[1] === 'z') obj.rotation.z = radians;
    } else if (parts[0] === 'scale') {
      const s = value as number;
      obj.scale.set(s, s, s);
    } else if (propPath === 'visible') {
      obj.visible = Boolean(value);
    } else if (LOOKS.has(propPath)) {
      this.changeLook(obj, propPath, value);
    }

    // What is written on it in a block, `knob: { angle: 90 }`, changes in that block.
    if (parts.length > 1) {
      const last = parts.at(-1)!;
      const block = parts
        .slice(0, -1)
        .reduce(readPart, (obj.userData.holoObject as ParsedObject | undefined)?.written);
      if (isHolder(block)) {
        (block as Record<string, unknown>)[last] = value;
        return;
      }
    }

    // Handle userData properties (like health, etc.)
    if (!(parts[0] in obj)) {
      obj.userData[propPath] = value;
    }
  }

  private queueAnimation(targetId: string, properties: Record<string, unknown>): void {
    const obj = this.objectMap.get(targetId) || this.scene.getObjectByName(targetId);
    if (!obj) {
      console.warn('[HoloScript] Animation target not found:', targetId);
      return;
    }

    const parsed = obj.userData.holoObject as ParsedObject | undefined;
    // `animate "Door" { animation: "open" }` starts the block the door has.
    const animation =
      typeof properties.animation === 'string'
        ? parsed?.animations?.find(({ name }) => name === properties.animation)
        : readSceneAnimation(properties, (place) => this.nowAt(obj, place));
    if (!animation) {
      console.warn(`[HoloScript] The animation of "${targetId}" moves nothing HoloScript can move`);
      return;
    }
    const still = parsed?.traits.some(({ name }) => name === 'motion_reduced');
    // Someone who asked for less motion gets the end of it at once.
    this.animations.play(
      targetId,
      still ? { ...animation, seconds: 0.001, delay: 0, runs: 1 } : animation
    );
  }

  /** Where a thing is, or how it looks, at this moment, as a scene would write it. */
  private nowAt(obj: THREE.Object3D, place: string): unknown {
    if (place === 'position' || place === 'scale') return obj[place].toArray();
    if (place === 'rotation')
      return [obj.rotation.x, obj.rotation.y, obj.rotation.z].map(inDegrees);
    return this.lookNow(obj, place);
  }

  private updateReactiveBindings(changedKey: string): void {
    // Update UI components bound to this state key
    const boundComponents = this.reactiveBindings.get(changedKey);
    if (!boundComponents) return;

    const newValue = this.state[changedKey];

    boundComponents.forEach((componentId) => {
      const component = this.uiComponents.get(componentId);
      if (!component) return;

      if (component.type === 'text') {
        // Update text content with new state value
        if (component.element && component.binding === changedKey) {
          component.element.textContent = String(newValue ?? '');
        }
      } else if (component.type === 'progress-bar') {
        // Update progress bar value
        const progressElement = component.element?.querySelector('.progress-fill') as HTMLElement;
        if (progressElement && typeof newValue === 'number') {
          progressElement.style.width = `${Math.min(100, Math.max(0, newValue))}%`;
        }
      } else if (component.type === 'input') {
        // Update input value
        const input = component.element as HTMLInputElement;
        if (input && input.value !== String(newValue)) {
          input.value = String(newValue ?? '');
        }
      }
    });

    // Emit state change event for external listeners
    emit('state:changed', { key: changedKey, value: newValue });
  }

  /**
   * Register a reactive binding between a state key and a UI component
   */
  private registerBinding(stateKey: string, componentId: string): void {
    if (!this.reactiveBindings.has(stateKey)) {
      this.reactiveBindings.set(stateKey, new Set());
    }
    this.reactiveBindings.get(stateKey)!.add(componentId);
  }

  /**
   * Helper to create geometry for preview rendering
   */
  private createGeometryForType(type: string): THREE.BufferGeometry {
    switch (type?.toLowerCase()) {
      case 'sphere':
      case 'orb':
        return new THREE.SphereGeometry(0.5, 16, 16);
      case 'cube':
      case 'box':
        return new THREE.BoxGeometry(1, 1, 1);
      case 'plane':
        return new THREE.PlaneGeometry(2, 2);
      case 'cylinder':
        return new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
      case 'cone':
        return new THREE.ConeGeometry(0.5, 1, 16);
      case 'torus':
        return new THREE.TorusGeometry(0.4, 0.15, 8, 24);
      default:
        return new THREE.SphereGeometry(0.5, 16, 16);
    }
  }

  private handleResize(): void {
    const width = this.config.container?.clientWidth || window.innerWidth;
    const height = this.config.container?.clientHeight || window.innerHeight;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private handleKeyDown(event: KeyboardEvent): void {
    const handler = this.composition?.logic.keyboardHandlers.get('on_keydown');
    if (handler) {
      this.runAction(handler, [
        {
          key: event.key,
          ctrl: event.ctrlKey,
          shift: event.shiftKey,
          alt: event.altKey,
        },
      ]);
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    const handler = this.composition?.logic.keyboardHandlers.get('on_keyup');
    if (handler) {
      this.runAction(handler, [
        {
          key: event.key,
          ctrl: event.ctrlKey,
          shift: event.shiftKey,
          alt: event.altKey,
        },
      ]);
    }
  }

  private clock = new THREE.Clock();

  /**
   * Update procedural skeleton animation based on animation type
   */
  private updateProceduralSkeleton(skelData: ProceduralSkeletonData, time: number): void {
    const { bones, phase, animationType, originalRotations } = skelData;

    // Animation parameters based on type
    interface AnimParams {
      speed: number;
      amplitude: number;
      breathing?: boolean;
      arms?: boolean;
      punch?: boolean;
      spine?: boolean;
      legs?: boolean;
      rightArm?: boolean;
      fullBody?: boolean;
    }
    const animations: Record<string, AnimParams> = {
      idle: { speed: 1.5, amplitude: 0.05, breathing: true },
      flexing: { speed: 2.0, amplitude: 0.3, arms: true },
      boxing: { speed: 4.0, amplitude: 0.4, arms: true, punch: true },
      situps: { speed: 1.5, amplitude: 0.3, spine: true },
      bicycleCrunch: { speed: 2.0, amplitude: 0.4, spine: true, legs: true },
      wave: { speed: 2.0, amplitude: 0.5, rightArm: true },
      dance: { speed: 3.0, amplitude: 0.3, fullBody: true },
    };

    const anim = animations[animationType] || animations['idle'];
    const t = time * anim.speed + phase;

    // Find key bones by common naming patterns
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      const name = bone.name.toLowerCase();
      const original = originalRotations[i];

      // Reset to original first
      bone.quaternion.copy(original);

      // Breathing effect on spine/chest
      if (anim.breathing && (name.includes('spine') || name.includes('chest'))) {
        const breathe = Math.sin(t * 0.8) * 0.03;
        bone.rotation.x += breathe;
      }

      // Full body subtle sway
      if (name.includes('hip') || name === 'root' || name === 'pelvis') {
        const sway = Math.sin(t * 0.5) * 0.02;
        bone.rotation.z += sway;
      }

      // Arm animations (flexing, boxing, waving)
      if (anim.arms || anim.rightArm) {
        if (name.includes('upperarm') || name.includes('upper_arm')) {
          const isRight = name.includes('right') || name.includes('_r');
          const _isLeft = name.includes('left') || name.includes('_l');

          if (anim.punch) {
            // Boxing punch alternation
            const punchPhase = isRight ? t : t + Math.PI;
            const punch = Math.max(0, Math.sin(punchPhase)) * anim.amplitude;
            bone.rotation.x -= punch * 0.5;
            bone.rotation.z += (isRight ? -1 : 1) * punch * 0.3;
          } else if (anim.rightArm && isRight) {
            // Wave with right arm
            const wave = Math.sin(t * 2) * anim.amplitude;
            bone.rotation.z += wave;
          } else if (anim.arms) {
            // Flexing - arms up and curling
            const flex = (1 + Math.sin(t)) * 0.5 * anim.amplitude;
            bone.rotation.x -= flex * 0.8;
            bone.rotation.z += (isRight ? -1 : 1) * 0.5;
          }
        }

        // Forearm/elbow animation
        if (name.includes('forearm') || name.includes('lower_arm') || name.includes('lowerarm')) {
          if (anim.punch) {
            const punchPhase = name.includes('right') ? t : t + Math.PI;
            const punch = Math.max(0, Math.sin(punchPhase)) * anim.amplitude;
            bone.rotation.x -= punch * 1.2; // Elbow bend
          } else if (anim.arms) {
            const flex = (1 + Math.sin(t * 1.5)) * 0.5 * anim.amplitude;
            bone.rotation.x -= flex * 1.5; // Bicep curl motion
          }
        }
      }

      // Spine animations (situps, crunches)
      if (anim.spine) {
        if (name.includes('spine') && !name.includes('spine1') && !name.includes('spine2')) {
          const crunch = Math.sin(t) * anim.amplitude;
          bone.rotation.x += crunch;
        }
        if (name.includes('spine1')) {
          const crunch = Math.sin(t) * anim.amplitude * 0.7;
          bone.rotation.x += crunch;
        }
        if (name.includes('spine2')) {
          const crunch = Math.sin(t) * anim.amplitude * 0.4;
          bone.rotation.x += crunch;
        }
      }

      // Leg animations (bicycle crunch)
      if (anim.legs) {
        if (name.includes('thigh') || name.includes('upperleg') || name.includes('upper_leg')) {
          const isRight = name.includes('right') || name.includes('_r');
          const legPhase = isRight ? t : t + Math.PI;
          const pedal = Math.sin(legPhase) * anim.amplitude;
          bone.rotation.x -= pedal * 0.8;
        }
        if (
          name.includes('shin') ||
          name.includes('lowerleg') ||
          name.includes('lower_leg') ||
          name.includes('calf')
        ) {
          const isRight = name.includes('right') || name.includes('_r');
          const legPhase = isRight ? t : t + Math.PI;
          const bend = Math.max(0, Math.sin(legPhase + 0.5)) * anim.amplitude;
          bone.rotation.x += bend * 0.6;
        }
      }

      // Head/neck subtle movement
      if (name.includes('head') || name.includes('neck')) {
        const nod = Math.sin(t * 0.7) * 0.02;
        const tilt = Math.sin(t * 0.5) * 0.01;
        bone.rotation.x += nod;
        bone.rotation.z += tilt;
      }
    }
  }

  /**
   * Start a directive action (animation with reps or rest period)
   */
  private startDirectiveAction(directive: DirectiveState): void {
    const action = directive.actions[directive.currentIndex];
    const modelName = getModelName(directive.model) || 'unknown';

    if (action.rest !== undefined) {
      // This is a rest action

      directive.isResting = true;
      directive.restEndTime = performance.now() + action.rest * 1000;

      // Stop all current animations during rest
      directive.mixer.stopAllAction();
    } else if (action.animation) {
      // This is an animation action
      const targetReps = action.reps || 1;

      // Find the animation clip
      const clip =
        // @ts-expect-error - TS18046 structural type mismatch
        directive.gltf.animations.find(
          (a: THREE.AnimationClip) => a.name.toLowerCase().includes(action.animation!.toLowerCase())
          // @ts-expect-error - TS18046 structural type mismatch
        ) || directive.gltf.animations[0];

      if (clip) {
        // Stop all current actions first
        directive.mixer.stopAllAction();

        // Play the animation on infinite loop - we'll count reps manually
        const animAction = directive.mixer.clipAction(clip);
        animAction.reset();
        animAction.setLoop(THREE.LoopRepeat, Infinity); // Infinite, we count manually
        animAction.play();

        // Track reps via loop event
        directive.currentReps = 0;

        const advanceToNextAction = () => {
          directive.mixer.removeEventListener('loop', onLoop);
          animAction.stop();

          // Move to next action
          directive.currentIndex++;

          if (directive.currentIndex >= directive.actions.length) {
            if (directive.loop) {
              directive.currentIndex = 0;
            } else {
              return;
            }
          }

          // Start next action
          this.startDirectiveAction(directive);
        };

        const onLoop = (event: { action: THREE.AnimationAction; loopDelta: number }) => {
          if (event.action === animAction) {
            directive.currentReps++;

            if (directive.currentReps >= targetReps) {
              advanceToNextAction();
            }
          }
        };

        directive.mixer.addEventListener('loop', onLoop);
      } else {
        console.warn(
          `[HoloScript] ${modelName}: Animation clip not found for "${action.animation}"`
        );
      }
    }
  }

  public update(delta: number): void {
    this.panels?.tick(performance.now());
    if (this.isPaused) return;

    // Update physics
    this.physicsWorld.step(delta);

    // Update traits
    this.traitSystem.update(delta);
    this.animations.update(delta);

    // Update input
    this.inputManager.update();

    // Update animation mixers
    for (const mixer of this.animationMixers) {
      mixer.update(delta);
    }

    // ... procedural animations (refactored from renderLoop)
  }

  private renderLoop = (): void => {
    if (!this.isRunning) return;

    // If manual mode, do nothing (external loop calls update)
    if (this.config.mode === 'manual') return;

    this.animationId = requestAnimationFrame(this.renderLoop);

    // FPS tracking
    this.frameCount++;
    const now = performance.now();
    if (now - this.lastFpsTime >= 1000) {
      this.currentFps = Math.round((this.frameCount * 1000) / (now - this.lastFpsTime));
      this.frameCount = 0;
      this.lastFpsTime = now;
    }

    const delta = this.clock.getDelta();
    this.update(delta);

    // ... procedural animations in update() now

    // Render logic (existing)

    // Update procedural animations
    const time = this.clock.getElapsedTime();
    for (const obj of this.proceduralAnimatedObjects) {
      // Check if this is procedural skeleton animation
      const ext = asModelExt(obj);
      const skelData = ext._proceduralSkeleton;
      if (skelData && ext._isProceduralSkeletonAnimated) {
        // Procedural skeleton animation - animate bones
        this.updateProceduralSkeleton(skelData, time);
      } else {
        // Simple breathing animation for non-skeleton models
        const phase = ext._breathePhase || 0;
        const baseScale = ext._baseScale;
        if (baseScale) {
          // Subtle breathing: scale oscillates ±2%
          const breathe = 1 + Math.sin(time * 2 + phase) * 0.02;
          // Subtle sway: rotate Y slightly
          const sway = Math.sin(time * 1.5 + phase) * 0.03;
          obj.scale.set(baseScale.x * breathe, baseScale.y * breathe, baseScale.z * breathe);
          obj.rotation.y = sway;
        }
      }
    }

    // Update patrolling objects
    for (const obj of this.patrollingObjects) {
      const patrol = asModelExt(obj)._patrol;
      if (!patrol) continue;

      const target = patrol.waypoints[patrol.currentIndex];
      const direction = target.clone().sub(obj.position);
      const distance = direction.length();

      if (distance < 0.1) {
        // Reached waypoint, move to next
        patrol.currentIndex = (patrol.currentIndex + 1) % patrol.waypoints.length;
      } else {
        // Move towards target
        direction.normalize();
        const moveDistance = patrol.speed * delta;
        obj.position.add(direction.multiplyScalar(Math.min(moveDistance, distance)));

        // Face movement direction
        obj.lookAt(target.x, obj.position.y, target.z);
      }
    }

    // Update directive objects (action sequences with reps and rest)
    const directiveNow = performance.now();
    for (const directive of this.directiveObjects) {
      if (directive.isResting) {
        // Check if rest period is over
        if (directiveNow >= directive.restEndTime) {
          directive.isResting = false;
          directive.currentIndex++;

          // Check if we've completed all actions
          if (directive.currentIndex >= directive.actions.length) {
            if (directive.loop) {
              directive.currentIndex = 0;
            } else {
              continue; // Done with this directive
            }
          }

          this.startDirectiveAction(directive);
        }
      }
    }

    // Update controls
    this.controls?.update();

    // Execute frame handlers
    for (const handler of this.composition?.logic.frameHandlers || []) {
      this.runAction(handler, []);
    }

    // Render main scene
    this.renderer.render(this.scene, this.camera);

    // Render UI viewport previews
    this.uiComponents.forEach((component) => {
      if (
        component.type === '3d-viewport' &&
        component.renderer &&
        component.scene &&
        component.camera
      ) {
        // @ts-expect-error - TS2339 structural type mismatch
        component.renderer.render(component.scene, component.camera);
      }
    });
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// UI COMPONENT INTERFACE
// ═══════════════════════════════════════════════════════════════════════════

interface UIComponent {
  element: HTMLElement;
  type: string;
  dispose: () => void;
  [key: string]: unknown;
}

/** How a step ended: what it gave, and whether that ends the action it stands in. */
interface StepResult {
  value: unknown;
  returned: boolean;
}

/** Where the steps of a thing keep which thing it is. */
const SELF = Symbol('self');

/** After this many turns a loop is stopped, so a page does not hang. */
const MAX_LOOP_TURNS = 10000;

/**
 * One call in another, this deep, is a function that calls itself without an end. Each one takes
 * several of the page's own calls, and the page runs out of those before 1000.
 */
const MAX_CALLS_DEEP = 250;

/** What gives nothing true when one side of it is not there. */
const NEEDS_BOTH = new Set('+ - * / % < > <= >='.split(' '));

/** What a list does with a function. */
const LIST_CALLS_WITH_FUNCTION = new Set(
  'map forEach filter find findIndex some every reduce'.split(' ')
);

/** The calls that change the list they are written on. */
const CHANGES_LIST = new Set('push pop shift unshift splice reverse'.split(' '));

/** How a thing looks, which its steps can change. */
const LOOKS = new Set(['color', 'emissive', 'emissiveIntensity', 'opacity']);

/** Handlers may set each other off this deep, then they are stopped. */
const MAX_ANSWERS_DEEP = 100;

interface ActionContext {
  state: Record<string, unknown>;
  setState: (key: string, value: unknown) => void;
  emit: typeof emit;
  parse_holo: (code: string) => { success: boolean; ast?: LoadedComposition; errors?: string[] };
  render_to_preview: (viewportId: string, ast: LoadedComposition) => void;
  format_holoscript: (code: string) => string;
  lint_holoscript: (code: string) => unknown[];
  get_fps: () => number;
  get_entities: () => string[];
  now: () => number;
}

// ═══════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

export function createRuntime(config: RuntimeConfig): HoloScriptRuntime {
  return new BrowserRuntime(config);
}

// For global/UMD build
if (typeof window !== 'undefined') {
  (window as unknown as WindowWithHoloScript).HoloScript = {
    createRuntime,
    version: '2.1.0',
  };
}

export { BrowserRuntime };
