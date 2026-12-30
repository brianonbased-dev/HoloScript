import type { Vector3 } from '../types';
/**
 * HoloScript → Godot GDScript Compiler
 *
 * Translates a HoloComposition AST into a Godot 4[0] GDScript file
 * that builds the scene tree programmatically via _ready().
 *
 * Emits:
 *   - extends Node3D script
 *   - _ready() for scene construction
 *   - MeshInstance3D, CollisionShape3D, RigidBody3D, Light3D, Camera3D
 *   - AudioStreamPlayer3D, Area3D (zones), Timer (timelines)
 *   - UI via CanvasLayer + Control nodes
 *
 * @version 1.0.0
 */

import type {
  HoloComposition,
  HoloObjectDecl,
  HoloSpatialGroup,
  HoloLight,
  HoloEnvironment,
  HoloCamera,
  HoloTimeline,
  HoloAudio,
  HoloZone,
  HoloUI,
  HoloTransition,
  HoloEffects,
  HoloValue,
} from '../parser/HoloCompositionTypes';
import { CompilerBase } from './CompilerBase';
import { compileAcousticTrait } from './godot-acoustic-bus';
import { ANSCapabilityPath, type ANSCapabilityPathValue } from '@holoscript/core-types/ans';
import {
  compileDomainBlocks,
  compileMaterialBlock,
  compilePhysicsBlock,
  compileParticleBlock,
  compilePostProcessingBlock,
  compileAudioSourceBlock,
  compileWeatherBlock,
  materialToGodot,
  physicsToGodot,
  particlesToGodot,
  postProcessingToGodot,
  audioSourceToGodot,
  weatherToGodot,
  compileNarrativeBlock,
  narrativeToGodot,
  compilePaymentBlock,
  paymentToGodot,
  compileHealthcareBlock,
  healthcareToGodot,
  compileRoboticsBlock,
  roboticsToGodot,
  compileIoTBlock,
  iotToGodot,
  compileDataVizBlock,
  datavizToGodot,
  compileEducationBlock,
  educationToGodot,
  compileMusicBlock,
  musicToGodot,
  compileArchitectureBlock,
  architectureToGodot,
  compileWeb3Block,
  web3ToGodot,
  compileProceduralBlock,
  proceduralToGodot,
  compileRenderingBlock,
  renderingToGodot,
  compileNavigationBlock,
  navigationToGodot,
  compileInputBlock,
  inputToGodot,
} from './DomainBlockCompilerMixin';
import { screenNumber } from './colorNumbers';
import {
  changes,
  engineClips,
  placed,
  readMoves,
  restOf,
  seenThrough,
  writes,
  type EngineClip,
  type EngineLine,
  type Rest,
} from './SceneClips';
import { SceneClicks, type ClickStep } from './SceneClicks';
import { sizeToTakeBack, sizesItsParts } from './SceneParts';
import { drawsNothing, isHidden, modelFile, modelPath, shapeName } from './SceneShapes';
import { eachCorner, otherShape } from './unitShapes';

export interface GodotCompilerOptions {
  className?: string;
  indent?: string;
  godotVersion?: '4.0' | '4.1' | '4.2' | '4.3';
  /** When set, emits a `# Provenance Hash:` banner (compile-time overhead bench / Paper 10). */
  provenanceHash?: string;
}

/** A number that Godot does not take for a whole one. */
const decimal = (n: number): string => {
  const text = String(Number(n.toFixed(6)) + 0);
  return /[.e]/.test(text) ? text : `${text}.0`;
};

const quoted = (text: string) => JSON.stringify(text);

/** In a scene where something moves. */
const PLAYER = `# === Animations ===
var _holo_clips = []

func _holo_move(thing: Node, clip: String, seconds: float, loops: bool, starts: bool, tracks: Array):
	var animation = Animation.new()
	animation.length = seconds
	animation.loop_mode = Animation.LOOP_LINEAR if loops else Animation.LOOP_NONE
	for track in tracks:
		var line = animation.add_track(track[0])
		animation.track_set_path(line, NodePath(track[1]))
		animation.track_set_interpolation_loop_wrap(line, false)
		for i in track[2].size():
			animation.track_insert_key(line, track[2][i], track[3][i])
	var library = AnimationLibrary.new()
	library.add_animation("clip", animation)
	var player = AnimationPlayer.new()
	player.name = clip
	player.add_animation_library("", library)
	thing.add_child(player)
	_holo_clips.append({"clip": clip, "thing": thing, "player": player, "animation": animation})
	if starts:
		_holo_begin(_holo_clips.back())

func _holo_begin(clip: Dictionary):
	var animation = clip["animation"]
	for line in animation.get_track_count():
		animation.track_set_enabled(line, true)
		# What a later one moves, an earlier one no longer does.
		for other in _holo_clips:
			if other["thing"] != clip["thing"] or other["player"] == clip["player"]:
				continue
			for i in other["animation"].get_track_count():
				if _holo_same(animation, line, other["animation"], i):
					other["animation"].track_set_enabled(i, false)
	clip["player"].stop()
	clip["player"].play("clip")
	clip["player"].advance(0)

func _holo_same(a: Animation, i: int, b: Animation, j: int) -> bool:
	var paths = [str(a.track_get_path(i)).trim_suffix(":a"), str(b.track_get_path(j)).trim_suffix(":a")]
	return a.track_get_type(i) == b.track_get_type(j) and paths[0] == paths[1]

## Starts an animation that waits, such as "Door.open".
func play_animation(clip: String):
	for one in _holo_clips:
		if one["clip"] == clip and is_instance_valid(one["thing"]):
			_holo_begin(one)
`.split('\n');

/** In a scene where something answers a click or being pointed at. */
const CLICKS = `# === Clicks ===
var _holo_answers = []
# How the looks that an answer asks about are now.
var _holo_looks = {}
var _holo_pointed = null
var _holo_faces = {}

func _holo_when(thing: Node, on: String, then: Callable):
	_holo_answers.append({"thing": thing, "on": on, "then": then})

func _holo_happen(thing, on: String):
	if not is_instance_valid(thing):
		return
	for one in _holo_answers:
		if one["thing"] == thing and one["on"] == on:
			one["then"].call()

## The thing at a place on the screen that answers, or the nearest one that it is a part of.
func _holo_at(place: Vector2, click: bool):
	var camera = get_viewport().get_camera_3d()
	if camera == null:
		return null
	var from = camera.project_ray_origin(place)
	var way = camera.project_ray_normal(place)
	var nearest = INF
	var found = null
	for shape in find_children("*", "GeometryInstance3D", true, false):
		var far = _holo_far(shape, from, way)
		if far < nearest:
			nearest = far
			found = shape
	while found != null and found != self:
		for one in _holo_answers:
			if one["thing"] == found and (one["on"] == "click") == click:
				return found
		found = found.get_parent()
	return null

# How far away the line meets what is drawn. It needs no body, so nothing else in the game changes.
func _holo_far(shape: Node, from: Vector3, way: Vector3) -> float:
	var place = shape.global_transform
	if not shape.is_visible_in_tree() or place.basis.determinant() == 0.0:
		return INF
	var inside = place.affine_inverse()
	var start = inside * from
	var line = inside.basis * way
	var around = shape.get_aabb().grow(0.001)
	var met = around.intersects_ray(start, line)
	if met == null and not around.has_point(start):
		return INF
	if shape is Label3D and met != null:
		return from.distance_to(place * met)
	if not (shape is MeshInstance3D) or shape.mesh == null:
		return INF
	if not _holo_faces.has(shape.mesh):
		_holo_faces[shape.mesh] = shape.mesh.get_faces()
	var faces = _holo_faces[shape.mesh]
	var nearest = INF
	for i in range(0, faces.size(), 3):
		var point = Geometry3D.ray_intersects_triangle(start, line, faces[i], faces[i + 1], faces[i + 2])
		if point != null:
			nearest = min(nearest, from.distance_to(place * point))
	return nearest

# A finger counts as the pointer. What the screen's own buttons take does not come here.
func _unhandled_input(event):
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		_holo_happen(_holo_at(event.position, true), "click")
`.split('\n');

/** In a scene where something answers being pointed at. */
const POINTING = `func _process(_delta):
	var pointed = _holo_at(get_viewport().get_mouse_position(), false)
	if pointed == _holo_pointed:
		return
	var left = _holo_pointed
	_holo_pointed = pointed
	_holo_happen(left, "hover_exit")
	_holo_happen(pointed, "hover_enter")
`.split('\n');

export class GodotCompiler extends CompilerBase {
  protected readonly compilerName = 'GodotCompiler';

  protected override getRequiredCapability(): ANSCapabilityPathValue {
    return ANSCapabilityPath.GODOT;
  }

  private options: Required<GodotCompilerOptions>;
  private lines: string[] = [];
  private indentLevel: number = 0;

  constructor(options: GodotCompilerOptions = {}) {
    super();
    this.options = {
      className: options.className || 'GeneratedScene',
      indent: options.indent || '\t',
      godotVersion: options.godotVersion || '4.3',
      provenanceHash: options.provenanceHash ?? '',
    };
  }

  compile(composition: HoloComposition, agentToken: string, outputPath?: string): string {
    // ─── Agent Identity Verification ───────────────────────────────────────
    this.validateCompilerAccess(agentToken, outputPath);
    // ───────────────────────────────────────────────────────────────────────
    // Objects (and an environment) written inside `scene` blocks are built the
    // same way as top-level ones, as children of this node. Everything _ready()
    // builds is a variable in that one function: objects, and also lights, groups,
    // sounds, zones, the camera, the environment and the UI, plus the variables
    // an object derives from its name (`X_mat`, `X_shape`, ...). A scene object
    // that would declare a variable already declared there is left out and named
    // in a WARNING below; the variables are read off what _ready() writes.
    this.clicks = undefined;
    const scenes = this.flattenScenes(composition, (name) => this.sanitizeName(name), {
      reserved: (content) => this.readyVariables(content),
      of: (obj) => this.variablesDeclaredBy(() => this.compileObject(obj, 'self')),
    });
    composition = scenes.composition;
    this.lines = [];
    this.indentLevel = 0;
    this.somethingMoves = false;
    const clicks = new SceneClicks(composition, (properties) =>
      restOf(properties, properties.find(({ key }) => key === 'scale')?.value)
    );
    this.clicks = clicks;

    this.emit(`# Auto-generated by HoloScript GodotCompiler`);
    this.emit(
      `# Source: composition "${this.escapeStringValue(composition.name as string, 'GDScript')}"`
    );
    this.emit(`# Target: Godot ${this.options.godotVersion}`);
    this.emit(`# Do not edit manually — regenerate from .holo source`);
    if (this.options.provenanceHash) {
      this.emit(`# Provenance Hash: ${this.options.provenanceHash}`);
    }
    for (const warning of this.sceneWarnings(scenes, 'GDScript')) {
      this.emit(`# WARNING: ${warning}`);
    }
    for (const sentence of clicks.leftOut) {
      this.emit(`# WARNING: ${sentence}`);
    }
    this.emit('');
    this.emit('extends Node3D');
    this.emit(`class_name ${this.options.className}`);
    this.emit('');

    // State variables
    if (composition.state) {
      this.emit('# === State ===');
      for (const prop of composition.state.properties) {
        const gdVal = this.toGDScriptValue(prop.value);
        this.emit(`var ${this.escapeStringValue(prop.key as string, 'GDScript')} = ${gdVal}`);
      }
      this.emit('');
    }

    // Ready function
    this.emit('func _ready():');
    this.indentLevel++;
    this.compileReady(composition);
    if (clicks.reactions.length) this.emitClicks(clicks);
    this.indentLevel--;
    this.emit('');
    const pointed = clicks.reactions.some(({ on }) => on !== 'click');
    for (const line of [
      ...(this.somethingMoves ? PLAYER : []),
      ...(clicks.reactions.length ? CLICKS : []),
      ...(pointed ? POINTING : []),
    ])
      this.emit(line.replace(/\t/g, this.options.indent));

    // Timeline functions
    if (composition.timelines) {
      for (const tl of composition.timelines) {
        this.compileTimeline(tl);
      }
    }

    // Transition functions
    if (composition.transitions) {
      for (const tr of composition.transitions) {
        this.compileTransition(tr);
      }
    }

    // Effects (as comments)
    if (composition.effects) {
      this.compileEffects(composition.effects);
    }

    // v4.2: Domain Blocks (materials, physics, particles, post-processing, audio, weather)
    this.compileGodotDomainBlocks(composition);

    return this.lines.join('\n');
  }

  /**
   * The body of _ready(), part by part; every variable a part declares lives in
   * that one function. compile() writes each part. readyVariables() passes a
   * `part` that reads what each one declares instead, so the parts are listed
   * here only, and a part added later is counted too.
   */
  private compileReady(
    composition: HoloComposition,
    part: (by: string, compile: () => void) => void = (_by, compile) => compile()
  ): void {
    // Environment
    const environment = composition.environment;
    if (environment) {
      part('the environment', () => this.compileEnvironment(environment));
    }

    // Lights
    if (composition.lights) {
      for (const light of composition.lights) {
        part('a light', () => this.compileLight(light));
      }
    }

    // Camera
    const camera = composition.camera;
    if (camera) {
      part('the camera', () => this.compileCamera(camera));
    }

    // Objects
    if (composition.objects) {
      for (const obj of composition.objects) {
        part('another object', () => this.compileObject(obj, 'self'));
      }
    }

    // Spatial groups
    if (composition.spatialGroups) {
      for (const group of composition.spatialGroups) {
        part('a group', () => this.compileSpatialGroup(group, 'self'));
      }
    }

    // Audio
    if (composition.audio) {
      for (const audio of composition.audio) {
        part('a sound', () => this.compileAudio(audio));
      }
    }

    // Zones
    if (composition.zones) {
      for (const zone of composition.zones) {
        part('a zone', () => this.compileZone(zone));
      }
    }

    // Timelines
    if (composition.timelines) {
      for (const tl of composition.timelines) {
        if (tl.autoplay) {
          part('a timeline', () => this.emit(`_play_${this.sanitizeName(tl.name)}()`));
        }
      }
    }

    // UI
    const ui = composition.ui;
    if (ui) {
      part('the UI overlay', () => this.compileUI(ui));
    }
  }

  /**
   * Every variable _ready() declares for `content`, each with plain words for the
   * part that declares it. Read off what each part writes, so a variable a part
   * derives from a name (`X_mat`, `X_shape`, `X_acoustic_bus_idx`) counts as well
   * as the name's own. State variables, timelines and transitions belong to the
   * class, not to _ready(): a variable there with the same name only shadows one,
   * which GDScript warns about but loads.
   */
  private readyVariables(content: HoloComposition): Map<string, string> {
    const variables = new Map<string, string>();
    this.compileReady(content, (by, compile) => {
      for (const name of this.variablesDeclaredBy(compile)) {
        if (!variables.has(name)) variables.set(name, by);
      }
    });
    return variables;
  }

  /** The variables `compile` declares, read off the lines it writes; those lines are dropped. */
  private variablesDeclaredBy(compile: () => void): string[] {
    const { lines, indentLevel } = this;
    this.lines = [];
    try {
      compile();
      return this.lines.flatMap((line) => /^\s*var\s+(\w+)/.exec(line)?.[1] ?? []);
    } finally {
      this.lines = lines;
      this.indentLevel = indentLevel;
    }
  }

  private compileGodotDomainBlocks(composition: HoloComposition): void {
    const domainBlocks = composition.domainBlocks ?? [];
    if (domainBlocks.length === 0) return;

    this.emit('');
    this.emit('# === v4.2 Domain Blocks ===');

    let blockIdx = 0;
    const compiled = compileDomainBlocks(
      domainBlocks,
      {
        material: (block) => {
          const mat = compileMaterialBlock(block);
          return materialToGodot(mat, `db${blockIdx++}`);
        },
        physics: (block) => {
          const phys = compilePhysicsBlock(block);
          return physicsToGodot(phys, `db${blockIdx++}`);
        },
        vfx: (block) => {
          const ps = compileParticleBlock(block);
          return particlesToGodot(ps, `db${blockIdx++}`);
        },
        postfx: (block) => {
          const pp = compilePostProcessingBlock(block);
          return postProcessingToGodot(pp);
        },
        audio: (block) => {
          const audio = compileAudioSourceBlock(block);
          return audioSourceToGodot(audio, `db${blockIdx++}`);
        },
        weather: (block) => {
          const weather = compileWeatherBlock(block);
          return weatherToGodot(weather);
        },
        narrative: (block) => {
          const narr = compileNarrativeBlock(block);
          return narrativeToGodot(narr);
        },
        payment: (block) => {
          const pay = compilePaymentBlock(block);
          return paymentToGodot(pay);
        },
        healthcare: (block) => {
          const h = compileHealthcareBlock(block);
          return healthcareToGodot(h);
        },
        robotics: (block) => {
          const r = compileRoboticsBlock(block);
          return roboticsToGodot(r);
        },
        iot: (block) => iotToGodot(compileIoTBlock(block)),
        dataviz: (block) => datavizToGodot(compileDataVizBlock(block)),
        education: (block) => educationToGodot(compileEducationBlock(block)),
        music: (block) => musicToGodot(compileMusicBlock(block)),
        architecture: (block) => architectureToGodot(compileArchitectureBlock(block)),
        web3: (block) => web3ToGodot(compileWeb3Block(block)),
        procedural: (block) => proceduralToGodot(compileProceduralBlock(block)),
        rendering: (block) => renderingToGodot(compileRenderingBlock(block)),
        navigation: (block) => navigationToGodot(compileNavigationBlock(block)),
        input: (block) => inputToGodot(compileInputBlock(block)),
      },
      (block) =>
        `# Domain block: ${block.domain}/${block.keyword} "${this.escapeStringValue(block.name as string, 'GDScript')}"`
    );

    for (const line of compiled) {
      for (const l of line.split('\n')) {
        this.emit(l);
      }
    }
  }

  private compileEnvironment(env: HoloEnvironment): void {
    this.emit('# === Environment ===');
    for (const prop of env.properties) {
      if (prop.key === 'preset' || prop.key === 'skybox') {
        this.emit(`var env = WorldEnvironment.new()`);
        this.emit(`env.environment = Environment.new()`);
        this.emit(`env.environment.background_mode = Environment.BG_SKY`);
        this.emit(`add_child(env)`);
      } else if (prop.key === 'fog' && typeof prop.value === 'object') {
        const fog = prop.value as Record<string, any>;
        this.emit(`# Fog settings`);
        if (fog.color) this.emit(`# fog_color: ${fog.color}`);
        if (fog.near !== undefined) this.emit(`# fog_near: ${fog.near}`);
        if (fog.far !== undefined) this.emit(`# fog_far: ${fog.far}`);
      } else if (prop.key === 'ambient_light') {
        this.emit(`# Ambient light intensity: ${prop.value}`);
      }
    }
    this.emit('');
  }

  private compileLight(light: HoloLight): void {
    const varName = this.sanitizeName(light.name);
    this.emit(`# Light: ${this.escapeStringValue(light.name as string, 'GDScript')}`);

    const typeMap: Record<string, string> = {
      directional: 'DirectionalLight3D',
      point: 'OmniLight3D',
      spot: 'SpotLight3D',
    };
    const gdType = typeMap[light.lightType] || 'DirectionalLight3D';
    this.emit(`var ${varName} = ${gdType}.new()`);
    this.emit(`${varName}.name = "${this.escapeStringValue(light.name as string, 'GDScript')}"`);

    for (const prop of light.properties) {
      if (prop.key === 'color') {
        this.emit(`${varName}.light_color = ${this.toColor(prop.value)}`);
      } else if (prop.key === 'intensity') {
        this.emit(`${varName}.light_energy = ${prop.value}`);
      } else if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}.position = ${this.toVector3(prop.value)}`);
      } else if (prop.key === 'cast_shadow' || prop.key === 'castShadow') {
        this.emit(`${varName}.shadow_enabled = ${prop.value}`);
      } else if (prop.key === 'distance') {
        this.emit(`${varName}.omni_range = ${prop.value}`);
      }
    }

    this.emit(`add_child(${varName})`);
    this.emit('');
  }

  private compileCamera(camera: HoloCamera): void {
    this.emit('# === Camera ===');
    this.emit('var cam = Camera3D.new()');
    const fov = this.findProp(camera.properties, 'fov');
    if (fov) this.emit(`cam.fov = ${fov}`);
    const pos = this.findProp(camera.properties, 'position');
    if (pos) this.emit(`cam.position = ${this.toVector3(pos)}`);
    const lookAt =
      this.findProp(camera.properties, 'look_at') || this.findProp(camera.properties, 'lookAt');
    if (lookAt) this.emit(`cam.look_at(${this.toVector3(lookAt)})`);
    const near = this.findProp(camera.properties, 'near');
    if (near) this.emit(`cam.near = ${near}`);
    const far = this.findProp(camera.properties, 'far');
    if (far) this.emit(`cam.far = ${far}`);
    this.emit('cam.current = true');
    this.emit('add_child(cam)');
    this.emit('');
  }

  private compileObject(obj: HoloObjectDecl, parentVar: string): void {
    const varName = this.sanitizeName(obj.name);
    const geometry = this.findObjProp(obj, 'geometry');
    const meshType = this.findObjProp(obj, 'mesh') || this.findObjProp(obj, 'type') || 'cube';
    const moves = readMoves(obj);
    // Scaled, the round ends of a capsule are squeezed. One of its own size keeps them round.
    const roundCapsule =
      (geometry || meshType) === 'capsule' &&
      !changes(moves, 'scale') &&
      !this.clicks?.resizes(obj.name)
        ? this.sizeOfRoundCapsule(obj)
        : undefined;
    const isText = meshType === 'text' || geometry === 'text';
    const file = modelFile(obj);
    const rest = restOf(obj.properties, this.findObjProp(obj, 'scale'));
    const { clips, looks } = this.clipsOf(obj.name, () =>
      moves ? engineClips({ of: obj, name: obj.name, moves, rest }) : []
    );
    const isModel = !!file || !!this.findObjProp(obj, 'model') || !!this.findObjProp(obj, 'src');
    const isSparkles = meshType === 'sparkles';
    const nothing = drawsNothing(obj);
    const hasPhysics = obj.traits?.some((t) => t.name === 'physics' || t.name === 'grabbable');
    const looksChange =
      !nothing &&
      !isModel &&
      !isSparkles &&
      (!!looks?.lines.length ||
        writes(clips, 'color', 'seen') ||
        changes(moves, 'color', 'opacity', 'emissive', 'emissiveIntensity'));
    const isLight = ['directional', 'point', 'spot', 'hemisphere', 'ambient', 'area'].includes(
      meshType as string
    );

    this.emit(`# Object: ${this.escapeStringValue(obj.name as string, 'GDScript')}`);

    if (isLight) {
      const lightMap: Record<string, string> = {
        directional: 'DirectionalLight3D',
        point: 'OmniLight3D',
        spot: 'SpotLight3D',
      };
      this.emit(`var ${varName} = ${lightMap[meshType as string] || 'DirectionalLight3D'}.new()`);
    } else if (isText) {
      this.emit(`var ${varName} = Label3D.new()`);
      const text = this.findObjProp(obj, 'text');
      if (text)
        this.emit(`${varName}.text = "${this.escapeStringValue(String(text), 'GDScript')}"`);
      const fontSize = this.findObjProp(obj, 'font_size');
      if (fontSize) this.emit(`${varName}.font_size = ${Math.round((fontSize as number) * 100)}`);
      const color = this.findObjProp(obj, 'color');
      if (color) this.emit(`${varName}.modulate = ${this.toColor(color)}`);
    } else if (isModel) {
      const src = file ?? `${this.findObjProp(obj, 'model') || this.findObjProp(obj, 'src')}.glb`;
      const path = `res://models/${this.escapeStringValue(modelPath(src), 'GDScript')}`;
      this.emit(
        `var ${varName} = load("${path}").instantiate() if ResourceLoader.exists("${path}") else Node3D.new()`
      );
      this.emit(
        `if not ResourceLoader.exists("${path}"): push_warning("The 3D model ${path} is not in this project")`
      );
    } else if (isSparkles) {
      this.emit(`var ${varName} = GPUParticles3D.new()`);
    } else if (nothing) {
      if (hasPhysics) {
        this.emit(`var ${varName}_body = RigidBody3D.new()`);
        this.emit(
          `${varName}_body.name = "${this.escapeStringValue(obj.name as string, 'GDScript')}"`
        );
      }
      this.emit(`var ${varName} = Node3D.new()`);
      if (hasPhysics) this.emit(`${varName}_body.add_child(${varName})`);
    } else {
      // Physics body wrapper if needed
      if (hasPhysics) {
        this.emit(`var ${varName}_body = RigidBody3D.new()`);
        this.emit(
          `${varName}_body.name = "${this.escapeStringValue(obj.name as string, 'GDScript')}"`
        );
      }

      this.emit(`var ${varName} = MeshInstance3D.new()`);

      const meshMap: Record<string, string> = {
        sphere: 'SphereMesh',
        cube: 'BoxMesh',
        cylinder: 'CylinderMesh',
        cone: 'CylinderMesh',
        plane: 'PlaneMesh',
        torus: 'TorusMesh',
        capsule: 'CapsuleMesh',
      };
      const shape = shapeName(geometry || meshType);
      const triangles = otherShape(shape, this.findObjProp(obj, 'radius'));
      const gdMesh = triangles ? 'ArrayMesh' : meshMap[shape] || 'BoxMesh';
      this.emit(`${varName}.mesh = ${gdMesh}.new()`);
      if (triangles) {
        // Godot has no word for it. A triangle there is seen from the side it runs clockwise on.
        const corners = eachCorner(triangles).reverse();
        const list = (what: 'at' | 'looks') =>
          `PackedVector3Array([${corners.map((one) => `Vector3(${one[what].join(', ')})`).join(', ')}])`;
        this.emit(`var ${varName}_faces = []`);
        this.emit(`${varName}_faces.resize(Mesh.ARRAY_MAX)`);
        this.emit(`${varName}_faces[Mesh.ARRAY_VERTEX] = ${list('at')}`);
        this.emit(`${varName}_faces[Mesh.ARRAY_NORMAL] = ${list('looks')}`);
        this.emit(
          `${varName}.mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, ${varName}_faces)`
        );
      }

      // Size. These are the sizes of the WebGPU export: one unit wide, high and deep.
      // Godot's own cylinders, planes, tori and capsules are larger.
      const size = this.findObjProp(obj, 'size');
      if (size && gdMesh === 'BoxMesh' && Array.isArray(size)) {
        this.emit(`${varName}.mesh.size = ${this.toVector3(size)}`);
      } else if (gdMesh === 'PlaneMesh') {
        const side = typeof size === 'number' ? size : 1;
        const [wide, high] = ['width', 'height'].map((word) => {
          const long = this.findObjProp(obj, word);
          return typeof long === 'number' ? long : side;
        });
        this.emit(`${varName}.mesh.size = Vector2(${wide}, ${high})`);
        if (this.planeStands(obj)) this.emit(`${varName}.mesh.orientation = PlaneMesh.FACE_Z`);
      } else if (gdMesh === 'CylinderMesh') {
        if ((geometry || meshType) === 'cone') this.emit(`${varName}.mesh.top_radius = 0`);
        this.emit(`${varName}.mesh.height = 1`);
      } else if (gdMesh === 'TorusMesh') {
        this.emit(`${varName}.mesh.inner_radius = 0.35`);
        this.emit(`${varName}.mesh.outer_radius = 0.65`);
      } else if (gdMesh === 'CapsuleMesh') {
        const [wide, high] = roundCapsule ?? [1, 1];
        this.emit(`${varName}.mesh.radius = ${wide / 2}`);
        this.emit(`${varName}.mesh.height = ${high}`);
      }

      // Material
      const material = this.findObjProp(obj, 'material');
      const color = this.findObjProp(obj, 'color');
      const mat = (material && typeof material === 'object' ? material : {}) as Record<string, any>;
      // A colour of the object itself wins over that of its material.
      const albedo = color || mat.color || mat.baseColor;
      if (mat === material || color || looksChange) {
        this.emit(`var ${varName}_mat = StandardMaterial3D.new()`);
        if (albedo) this.emit(`${varName}_mat.albedo_color = ${this.toColor(albedo)}`);
        if (mat.roughness !== undefined) this.emit(`${varName}_mat.roughness = ${mat.roughness}`);
        const metalness = mat.metalness ?? mat.metallic;
        if (metalness !== undefined) this.emit(`${varName}_mat.metallic = ${metalness}`);
        if (mat.emissive) {
          this.emit(`${varName}_mat.emission_enabled = true`);
          this.emit(`${varName}_mat.emission = ${this.toColor(mat.emissive)}`);
        }
        if (mat.transmission) {
          this.emit(`${varName}_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA`);
        }
        if (looksChange)
          this.emitChangingLooks(`${varName}_mat`, looks ? [...clips, looks] : clips, rest);
        this.emit(`${varName}.material_override = ${varName}_mat`);
      }

      // Collider
      const hasCollider = obj.traits?.some(
        (t) => t.name === 'collidable' || t.name === 'physics' || t.name === 'grabbable'
      );
      if (hasCollider && !hasPhysics) {
        this.emit(`var ${varName}_static = StaticBody3D.new()`);
        this.emit(`var ${varName}_shape = CollisionShape3D.new()`);
        this.emit(`${varName}_shape.shape = ${varName}.mesh.create_convex_shape()`);
        this.emit(`${varName}_static.add_child(${varName}_shape)`);
        // The body is in the thing, so that it goes where the thing goes.
        this.emit(`${varName}.add_child(${varName}_static)`);
      }

      if (hasPhysics) {
        this.emit(`var ${varName}_shape = CollisionShape3D.new()`);
        this.emit(`${varName}_shape.shape = ${varName}.mesh.create_convex_shape()`);
        this.emit(`${varName}_body.add_child(${varName}_shape)`);
        this.emit(`${varName}_body.add_child(${varName})`);
      }
    }

    this.emit(`${varName}.name = "${this.escapeStringValue(obj.name as string, 'GDScript')}"`);

    // Position, rotation, scale
    const pos = this.findObjProp(obj, 'position');
    if (isHidden(obj)) this.emit(`${varName}.visible = false`);
    // A word for a place on a screen, such as "top-left", is no place in a scene.
    if (pos && typeof pos !== 'string') this.emit(`${varName}.position = ${this.toVector3(pos)}`);
    const rot = this.findObjProp(obj, 'rotation');
    if (Array.isArray(rot)) this.emitTurn(varName, rot);
    const scale = this.findObjProp(obj, 'scale');
    if (scale && !roundCapsule) this.emit(`${varName}.scale = ${this.toVector3(scale)}`);

    // Add to parent
    if (hasPhysics) {
      this.emit(`${parentVar}.add_child(${varName}_body)`);
    } else {
      this.emit(`${parentVar}.add_child(${varName})`);
    }
    if (hasPhysics && placed(clips)) this.emit(`${varName}_body.freeze = true`);
    this.emitClips(
      varName,
      isText ? 'modulate' : looksChange && !isLight ? 'material_override' : '',
      clips
    );

    // Expanded trait handling
    if (obj.traits) {
      for (const trait of obj.traits) {
        const tn = trait.name;
        // Skip traits already handled inline
        if (tn === 'collidable' || tn === 'physics' || tn === 'grabbable') continue;

        // Environment Understanding
        if (tn === 'plane_detection') {
          this.emit(`# @plane_detection — use XRServer plane detection`);
        } else if (tn === 'mesh_detection') {
          this.emit(`# @mesh_detection — use XRServer mesh tracking`);
        } else if (tn === 'anchor' || tn === 'persistent_anchor' || tn === 'shared_anchor') {
          this.emit(`# @${tn} — XRAnchor3D`);
        } else if (tn === 'occlusion') {
          this.emit(`# @occlusion — Environment3D occlusion`);
        } else if (tn === 'light_estimation') {
          this.emit(`# @light_estimation — XR light estimation`);
        }
        // Physics Expansion
        else if (tn === 'cloth') {
          this.emit(`var ${varName}_soft = SoftBody3D.new()`);
          this.emit(
            `${varName}_soft.name = "${this.escapeStringValue(obj.name as string, 'GDScript')}_cloth"`
          );
          this.emit(`# @cloth — configure SoftBody3D stiffness/damping`);
        } else if (tn === 'wind') {
          this.emit(`# @wind — use GPUParticles3D attractor or custom force`);
        } else if (tn === 'fluid') {
          this.emit(`# @fluid — custom SPH/particle fluid simulation`);
        } else if (tn === 'destruction') {
          this.emit(`# @destruction — pre-fractured mesh swap on impact`);
        } else if (tn === 'rope' || tn === 'chain') {
          this.emit(`# @${tn} — use PinJoint3D chain or custom solver`);
        }
        // Spatial Audio
        else if (tn === 'reverb_zone') {
          this.emit(`var ${varName}_reverb = AudioEffectReverb.new()`);
          this.emit(`# @reverb_zone — add to AudioBus`);
        } else if (tn === 'audio_material' || tn === 'audio_occlusion' || tn === 'audio_portal') {
          // E-G16: real Godot acoustic bus + AudioEffect chain (module-first), not a comment.
          const acoustic = compileAcousticTrait(
            tn,
            (trait.config || {}) as Record<string, unknown>,
            varName
          );
          if (acoustic) {
            for (const line of acoustic.lines) this.emit(line);
          }
        } else if (tn === 'ambisonics' || tn === 'hrtf' || tn === 'head_tracked_audio') {
          // Not yet modeled as DSP — kept as an honest config-preserving comment.
          this.emit(`# @${tn} — spatial audio: ${JSON.stringify(trait.config || {})}`);
        }
        // Volumetric Content
        else if (
          tn === 'gaussian_splat' ||
          tn === 'nerf' ||
          tn === 'volumetric_video' ||
          tn === 'point_cloud' ||
          tn === 'photogrammetry'
        ) {
          this.emit(`# @${tn} — volumetric renderer: ${JSON.stringify(trait.config || {})}`);
        }
        // Accessibility
        else if (
          tn === 'accessible' ||
          tn === 'alt_text' ||
          tn === 'screen_reader' ||
          tn === 'high_contrast' ||
          tn === 'motion_reduced' ||
          tn === 'magnifiable'
        ) {
          this.emit(`# @${tn} — accessibility: ${JSON.stringify(trait.config || {})}`);
        }
        // Input Modalities
        else if (
          tn === 'eye_tracking' ||
          tn === 'hand_tracking' ||
          tn === 'body_tracking' ||
          tn === 'face_tracking' ||
          tn === 'controller'
        ) {
          this.emit(`# @${tn} — XR input: ${JSON.stringify(trait.config || {})}`);
        }
        // V43 AI/XR Traits
        else if (tn === 'spatial_persona') {
          this.emit(`# @spatial_persona — visionOS-specific; use custom avatar scene for Godot`);
        } else if (tn === 'shareplay') {
          this.emit(`# @shareplay — multiplayer via ENetMultiplayerPeer or WebSocketPeer`);
        } else if (tn === 'object_tracking') {
          this.emit(`# @object_tracking — use XRTracker or custom vision-based tracker`);
        } else if (tn === 'scene_reconstruction') {
          this.emit(`# @scene_reconstruction — use XRServer environment mesh`);
        } else if (tn === 'eye_tracked' || tn === 'eye_hand_fusion') {
          this.emit(`# @${tn} — use XRPositionalTracker for eye/hand data`);
        } else if (
          tn === 'controlnet' ||
          tn === 'ai_texture_gen' ||
          tn === 'diffusion_realtime' ||
          tn === 'ai_upscaling' ||
          tn === 'ai_inpainting'
        ) {
          this.emit(`# @${tn} — AI generation: route to external inference or GDExtension`);
        } else if (tn === 'neural_link' || tn === 'neural_forge') {
          this.emit(`# @${tn} — neural interface: ${JSON.stringify(trait.config || {})}`);
        } else if (tn === 'embedding_search' || tn === 'ai_npc_brain' || tn === 'vector_db') {
          this.emit(`# @${tn} — knowledge/AI: integrate via HTTP or GDExtension`);
        } else if (tn === 'vision' || tn === 'ai_vision' || tn === 'spatial_awareness') {
          this.emit(`# @${tn} — computer vision: use OpenCV GDExtension or XRServer`);
        } else if (tn === 'neural_animation') {
          this.emit(`# @neural_animation — motion matching via AnimationTree + custom solver`);
        }
        // Catch-all
        else {
          this.emit(`# @${tn}: ${JSON.stringify(trait.config || {})}`);
        }
      }
    }

    // Children
    if (obj.children?.length) {
      let holder = varName;
      const own = sizeToTakeBack(
        roundCapsule ? undefined : scale,
        this.findObjProp(obj, 'scale_parts')
      );
      if (own) {
        // A part keeps its own size (SceneParts.ts).
        holder = `${varName}_parts`;
        this.emit(`var ${holder} = Node3D.new()`);
        this.emit(
          `${holder}.name = "${this.escapeStringValue(obj.name as string, 'GDScript')} parts"`
        );
        this.emit(`${holder}.scale = Vector3(${own.map((n) => `1.0 / ${n}`).join(', ')})`);
        this.emit(`${varName}.add_child(${holder})`);
      }
      for (const child of obj.children) this.compileObject(child, holder);
    }

    this.emit('');
  }

  /**
   * [width, height] of a capsule that can be made at its own size: it is round, higher
   * than wide, and nothing inside it is to have its scale.
   */
  private sizeOfRoundCapsule(obj: HoloObjectDecl): [number, number] | undefined {
    const scale = this.findObjProp(obj, 'scale');
    const misses = obj.children?.length && sizesItsParts(this.findObjProp(obj, 'scale_parts'));
    if (!Array.isArray(scale) || misses) return undefined;
    const [wide, high, deep] = scale;
    if (typeof wide !== 'number' || typeof high !== 'number') return undefined;
    return wide === deep && wide > 0 && high > wide ? [wide, high] : undefined;
  }

  private compileSpatialGroup(group: HoloSpatialGroup, parentVar: string): void {
    const varName = this.sanitizeName(group.name);
    this.emit(`# Spatial Group: ${this.escapeStringValue(group.name as string, 'GDScript')}`);
    this.emit(`var ${varName} = Node3D.new()`);
    this.emit(`${varName}.name = "${this.escapeStringValue(group.name as string, 'GDScript')}"`);

    for (const prop of group.properties) {
      if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}.position = ${this.toVector3(prop.value)}`);
      } else if (prop.key === 'rotation' && Array.isArray(prop.value)) {
        this.emitTurn(varName, prop.value);
      } else if (prop.key === 'scale' && prop.value) {
        this.emit(`${varName}.scale = ${this.toVector3(prop.value)}`);
      }
    }

    this.emit(`${parentVar}.add_child(${varName})`);
    const { properties, name } = group;
    const moves = readMoves({ properties });
    const rest = restOf(properties, this.findProp(properties, 'scale'));
    const { clips } = this.clipsOf(name, () =>
      moves ? engineClips({ of: group, name, moves, rest }) : []
    );
    this.emitClips(varName, '', clips);

    for (const obj of group.objects) {
      this.compileObject(obj, varName);
    }

    if (group.groups) {
      for (const sub of group.groups) {
        this.compileSpatialGroup(sub, varName);
      }
    }

    this.emit('');
  }

  private compileAudio(audio: HoloAudio): void {
    const varName = this.sanitizeName(audio.name);
    const spatial = audio.properties.find((p) => p.key === 'spatial')?.value;

    this.emit(`# Audio: ${this.escapeStringValue(audio.name as string, 'GDScript')}`);
    if (spatial) {
      this.emit(`var ${varName} = AudioStreamPlayer3D.new()`);
    } else {
      this.emit(`var ${varName} = AudioStreamPlayer.new()`);
    }
    this.emit(`${varName}.name = "${this.escapeStringValue(audio.name as string, 'GDScript')}"`);

    for (const prop of audio.properties) {
      if (prop.key === 'src' || prop.key === 'source') {
        this.emit(`${varName}.stream = load("res://audio/${prop.value}")`);
      } else if (prop.key === 'volume') {
        this.emit(`${varName}.volume_db = linear_to_db(${prop.value})`);
      } else if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}.position = ${this.toVector3(prop.value)}`);
      } else if (prop.key === 'distance') {
        this.emit(`${varName}.max_distance = ${prop.value}`);
      }
    }

    const loop = audio.properties.find((p) => p.key === 'loop')?.value;
    this.emit(`add_child(${varName})`);
    this.emit(`${varName}.play()`);
    if (loop) {
      this.emit(`${varName}.finished.connect(func(): ${varName}.play())`);
    }
    this.emit('');
  }

  private compileZone(zone: HoloZone): void {
    const varName = this.sanitizeName(zone.name);
    this.emit(`# Zone: ${this.escapeStringValue(zone.name as string, 'GDScript')}`);
    this.emit(`var ${varName} = Area3D.new()`);
    this.emit(`${varName}.name = "${this.escapeStringValue(zone.name as string, 'GDScript')}"`);

    const shape = zone.properties.find((p) => p.key === 'shape')?.value;
    this.emit(`var ${varName}_shape = CollisionShape3D.new()`);

    if (shape === 'box') {
      this.emit(`${varName}_shape.shape = BoxShape3D.new()`);
      const size = zone.properties.find((p) => p.key === 'size')?.value;
      if (size && Array.isArray(size)) {
        this.emit(`${varName}_shape.shape.size = ${this.toVector3(size)}`);
      }
    } else if (shape === 'sphere') {
      this.emit(`${varName}_shape.shape = SphereShape3D.new()`);
      const radius = zone.properties.find((p) => p.key === 'radius')?.value;
      if (radius) this.emit(`${varName}_shape.shape.radius = ${radius}`);
    }

    this.emit(`${varName}.add_child(${varName}_shape)`);

    const pos = zone.properties.find((p) => p.key === 'position')?.value;
    if (pos) this.emit(`${varName}.position = ${this.toVector3(pos)}`);

    // Connect handlers
    for (const handler of zone.handlers) {
      if (handler.event === 'on_enter') {
        this.emit(
          `${varName}.body_entered.connect(func(body): print("${this.escapeStringValue(zone.name as string, 'GDScript')}: enter"))`
        );
      } else if (handler.event === 'on_exit') {
        this.emit(
          `${varName}.body_exited.connect(func(body): print("${this.escapeStringValue(zone.name as string, 'GDScript')}: exit"))`
        );
      }
    }

    this.emit(`add_child(${varName})`);
    this.emit('');
  }

  private compileTimeline(tl: HoloTimeline): void {
    const varName = this.sanitizeName(tl.name);
    this.emit(`func _play_${varName}():`);
    this.indentLevel++;

    this.emit(`var tween = create_tween()`);
    if (tl.loop) {
      this.emit(`tween.set_loops()`);
    }

    for (const entry of tl.entries) {
      if (entry.action.kind === 'animate') {
        this.emit(
          `tween.tween_callback(func(): pass) # animate "${entry.action.target}" at ${entry.time}s`
        );
        for (const [key, value] of Object.entries(entry.action.properties)) {
          this.emit(`# ${key}: ${JSON.stringify(value)}`);
        }
      } else if (entry.action.kind === 'emit') {
        this.emit(
          `tween.tween_callback(func(): print("Event: ${entry.action.event}")).set_delay(${entry.time})`
        );
      } else if (entry.action.kind === 'call') {
        this.emit(
          `tween.tween_callback(func(): ${entry.action.method}()).set_delay(${entry.time})`
        );
      }
    }

    this.indentLevel--;
    this.emit('');
  }

  private compileTransition(tr: HoloTransition): void {
    const varName = this.sanitizeName(tr.name);
    this.emit(`func ${varName}():`);
    this.indentLevel++;

    const target = tr.properties.find((p) => p.key === 'target')?.value;
    const effect = tr.properties.find((p) => p.key === 'effect')?.value;
    const duration = tr.properties.find((p) => p.key === 'duration')?.value;

    this.emit(`# Transition: ${effect} (${duration}s)`);
    if (target) {
      this.emit(`get_tree().change_scene_to_file("res://scenes/${target}.tscn")`);
    }

    this.indentLevel--;
    this.emit('');
  }

  private compileEffects(effects: HoloEffects): void {
    this.emit('# === Post-Processing (configure via WorldEnvironment) ===');
    for (const effect of effects.effects) {
      this.emit(`# Effect: ${effect.effectType} — ${JSON.stringify(effect.properties)}`);
    }
    this.emit('');
  }

  private compileUI(ui: HoloUI): void {
    this.emit('# === UI Overlay ===');
    this.emit('var ui_layer = CanvasLayer.new()');
    this.emit('ui_layer.name = "HoloUI"');
    this.emit('add_child(ui_layer)');
    this.emit('');

    for (const el of ui.elements) {
      const varName = this.sanitizeName(el.name);
      const elType = el.properties.find((p) => p.key === 'type')?.value;

      this.emit(`# UI: ${this.escapeStringValue(el.name as string, 'GDScript')} (${elType})`);
      if (elType === 'text') {
        this.emit(`var ${varName} = Label.new()`);
        const text = el.properties.find((p) => p.key === 'text')?.value;
        if (text)
          this.emit(`${varName}.text = "${this.escapeStringValue(String(text), 'GDScript')}"`);
      } else if (elType === 'progress') {
        this.emit(`var ${varName} = ProgressBar.new()`);
      } else if (elType === 'panel') {
        this.emit(`var ${varName} = Panel.new()`);
      } else {
        this.emit(`var ${varName} = Control.new()`);
      }
      this.emit(`${varName}.name = "${this.escapeStringValue(el.name as string, 'GDScript')}"`);

      const pos = el.properties.find((p) => p.key === 'position')?.value;
      if (pos && Array.isArray(pos)) {
        this.emit(`${varName}.position = Vector2(${pos[0]}, ${pos[1]})`);
      }
      const size = el.properties.find((p) => p.key === 'size')?.value;
      if (size && Array.isArray(size)) {
        this.emit(`${varName}.size = Vector2(${size[0]}, ${size[1]})`);
      }

      this.emit(`ui_layer.add_child(${varName})`);
      this.emit('');
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────

  private emit(line: string): void {
    this.lines.push(this.options.indent.repeat(this.indentLevel) + line);
  }

  private sanitizeName(name: string): string {
    // A name there cannot begin with a digit.
    return name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^\d/, '_$&');
  }

  /** Whether anything written so far moves, and the script needs what plays it. */
  private somethingMoves = false;

  /** What a click does in this scene. Not known yet while the names in it are being looked at. */
  private clicks: SceneClicks | undefined;

  private clipsOf(name: string, clips: () => EngineClip[]) {
    return this.clicks?.of(name, clips) ?? { clips: clips(), looks: undefined };
  }

  /** What each thing does on a click, once all of them are there. */
  private emitClicks({ reactions, asked }: SceneClicks): void {
    this.emit('# === Clicks ===');
    for (const [look, is] of asked) this.emit(`_holo_looks[${quoted(look)}] = ${quoted(is)}`);
    for (const { of, on, steps } of reactions) {
      this.emit(`_holo_when(${this.sanitizeName(of)}, "${on}", func():`);
      this.indentLevel++;
      for (const step of steps) this.emitStep(step, asked);
      this.indentLevel--;
      this.emit(')');
    }
  }

  private emitStep(step: ClickStep, asked: ReadonlyMap<string, string>): void {
    if ('ask' in step) {
      const { ask, not, yes, no } = step;
      const [first, second] = yes.length ? [yes, no] : [no, []];
      const same = yes.length ? !not : not;
      this.emit(`if _holo_looks[${quoted(ask.look)}] ${same ? '==' : '!='} ${quoted(ask.is)}:`);
      this.indentLevel++;
      for (const one of first) this.emitStep(one, asked);
      this.indentLevel--;
      if (!second.length) return;
      this.emit('else:');
      this.indentLevel++;
      for (const one of second) this.emitStep(one, asked);
      this.indentLevel--;
      return;
    }
    if ('play' in step) {
      this.somethingMoves = true;
      this.emit(`play_animation(${quoted(step.play)})`);
    } else if ('set' in step) this.emitChange(step);
    if (step.now && asked.has(step.now.look))
      this.emit(`_holo_looks[${quoted(step.now.look)}] = ${quoted(step.now.is)}`);
  }

  private emitChange({ set, of, kind, to }: Extract<ClickStep, { set: unknown }>): void {
    const name = this.sanitizeName(of);
    const mat = `${name}_mat`;
    const numbers = to.map(decimal).join(', ');
    const paint =
      kind === 'light'
        ? `${name}.light_color`
        : kind === 'text'
          ? `${name}.modulate`
          : `${mat}.albedo_color`;
    const written: Record<typeof set, string> = {
      position: `${name}.position = Vector3(${numbers})`,
      turn: `${name}.quaternion = Quaternion(${numbers})`,
      scale: `${name}.scale = Vector3(${numbers})`,
      paint: `${paint} = Color(${numbers}, ${paint}.a)`,
      seen: `${mat}.albedo_color.a = ${numbers}`,
      glow: `${mat}.emission = Color(${numbers})`,
      strength: `${mat}.emission_energy_multiplier = ${numbers}`,
      visible: `${name}.visible = ${!!to[0]}`,
    };
    this.emit(written[set]);
  }

  /** What a material needs before its looks can change, and how it is until they do. */
  private emitChangingLooks(mat: string, clips: EngineClip[], rest: Rest): void {
    if (seenThrough(clips)) {
      this.emit(`${mat}.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA`);
      if (rest.opacity) this.emit(`${mat}.albedo_color.a = ${rest.opacity}`);
    }
    if (writes(clips, 'glow')) {
      const color = (rest.emissive ?? [0, 0, 0]).map((n) => decimal(screenNumber(n)));
      this.emit(`${mat}.emission_enabled = true`);
      this.emit(`${mat}.emission = Color(${color.join(', ')})`);
      this.emit(`${mat}.emission_energy_multiplier = ${decimal(rest.emissiveIntensity?.[0] ?? 1)}`);
    }
  }

  /** How a thing moves. `paint` is the property that its looks are in, if any. */
  private emitClips(varName: string, paint: string, clips: EngineClip[]): void {
    const isText = paint === 'modulate';
    const color = isText ? paint : `${paint}:albedo_color`;
    const of = (type: string, first = 0, last = Infinity) => {
      return (value: number[]) => `${type}(${value.slice(first, last).map(decimal).join(', ')})`;
    };
    type Written = [kind: string, path: string, write: (value: number[]) => string];
    const looks = (written: Written[], seen = true) => (paint && seen ? written : []);
    const written: Record<EngineLine, Written[]> = {
      position: [['TYPE_POSITION_3D', '.', of('Vector3')]],
      turn: [['TYPE_ROTATION_3D', '.', of('Quaternion')]],
      scale: [['TYPE_SCALE_3D', '.', of('Vector3')]],
      color: looks([['TYPE_VALUE', `.:${color}`, of('Color')]]),
      seen: looks([['TYPE_VALUE', `.:${color}:a`, of('')]]),
      glow: looks(
        [
          ['TYPE_VALUE', `.:${paint}:emission`, of('Color', 0, 3)],
          ['TYPE_VALUE', `.:${paint}:emission_energy_multiplier`, of('', 3)],
        ],
        !isText
      ),
    };
    for (const { name, seconds, starts, loops, lines } of clips) {
      const tracks = lines.flatMap(({ what, track: { times, values } }) =>
        written[what].map(
          ([kind, path, write]) =>
            `[Animation.${kind}, "${path}", [${times.map(decimal).join(', ')}], [${values.map(write).join(', ')}]]`
        )
      );
      if (!tracks.length) continue;
      this.somethingMoves = true;
      this.emit(
        `_holo_move(${varName}, "${this.escapeStringValue(name, 'GDScript')}", ${decimal(seconds)}, ${loops}, ${starts}, [`
      );
      this.indentLevel++;
      for (const track of tracks) this.emit(`${track},`);
      this.indentLevel--;
      this.emit('])');
    }
  }

  /** Turns a node. Godot does so about Z, then X, then Y, and HoloScript about Z, then Y, then X. */
  private emitTurn(varName: string, turn: HoloValue[]): void {
    if (turn.filter(Boolean).length > 1) {
      this.emit(`${varName}.rotation_order = EULER_ORDER_XYZ`);
    }
    this.emit(`${varName}.rotation_degrees = ${this.toVector3(turn)}`);
  }

  /**
   * Does this plane stand up before it is turned (docs/guides/objects.md, "Planes")? Worked out here
   * and not shared with the WebGPU export, so that the cross-target check can hold them together.
   */
  private planeStands(obj: HoloObjectDecl): boolean {
    if (typeof this.findObjProp(obj, 'height') === 'number') return true;
    const numbers = (value: unknown): number[] =>
      Array.isArray(value) && value.every((n) => Number.isFinite(n)) ? value : [];
    const isTurned = numbers(this.findObjProp(obj, 'rotation')).length > 0;
    const size = numbers(this.findObjProp(obj, 'scale') || this.findObjProp(obj, 'size'));
    if (size.length !== 3) return isTurned;
    const [x, y, z] = size;
    const isSign = z === 1 ? y !== 1 || x > 1 : z < x && z <= y;
    const isFloor = x > 1 && z > 1 && y <= 1;
    return isSign || (isTurned && !isFloor);
  }

  private toVector3(arr: HoloValue): string {
    if (Array.isArray(arr) && arr.length >= 3) {
      return `Vector3(${arr[0]}, ${arr[1]}, ${arr[2]})`;
    }
    return `Vector3(${arr}, ${arr}, ${arr})`;
  }

  private toColor(value: HoloValue): string {
    if (typeof value === 'string' && value.startsWith('#')) {
      return `Color.html("${value}")`;
    }
    return `Color.WHITE`;
  }

  private toGDScriptValue(value: HoloValue): string {
    if (typeof value === 'number') return `${value}`;
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'string') return `"${this.escapeStringValue(value, 'GDScript')}"`;
    if (value === null) return 'null';
    if (Array.isArray(value)) return `[${value.map((v) => this.toGDScriptValue(v)).join(', ')}]`;
    return 'null';
  }

  private findProp(
    props: Array<{ key: string; value: HoloValue }>,
    key: string
  ): HoloValue | undefined {
    return props?.find((p) => p.key === key)?.value;
  }

  private findObjProp(obj: HoloObjectDecl, key: string): HoloValue | undefined {
    return obj.properties?.find((p) => p.key === key)?.value;
  }
}
