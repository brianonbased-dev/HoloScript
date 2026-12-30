import type { Vector3 } from '../types';
/**
 * HoloScript → Unity C# Compiler
 *
 * Translates a HoloComposition AST into a Unity C# MonoBehaviour script
 * that recreates the scene programmatically at runtime.
 *
 * Emits:
 *   - A single C# class inheriting MonoBehaviour
 *   - Awake() method for scene construction
 *   - GameObjects with MeshRenderer, MeshFilter, Collider, Rigidbody
 *   - Light components, Camera setup, Audio sources
 *   - Timeline/animation via DOTween-compatible calls (comments)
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
  HoloValue,
  HoloEffects,
} from '../parser/HoloCompositionTypes';
import { CompilerBase } from './CompilerBase';
import type { HolomapPointCloudPayload } from './HolomapExportPayload';
import { ANSCapabilityPath, type ANSCapabilityPathValue } from '@holoscript/core-types/ans';
import {
  compileDomainBlocks,
  compileMaterialBlock,
  compilePhysicsBlock,
  compileParticleBlock,
  compilePostProcessingBlock,
  compileAudioSourceBlock,
  compileWeatherBlock,
  materialToUnity,
  physicsToUnity,
  particlesToUnity,
  postProcessingToUnity,
  audioSourceToUnity,
  weatherToUnity,
  compileNarrativeBlock,
  narrativeToUnity,
  compilePaymentBlock,
  paymentToUnity,
  compileHealthcareBlock,
  healthcareToUnity,
  compileRoboticsBlock,
  roboticsToUnity,
  compileIoTBlock,
  iotToUnity,
  compileDataVizBlock,
  datavizToUnity,
  compileEducationBlock,
  educationToUnity,
  compileMusicBlock,
  musicToUnity,
  compileArchitectureBlock,
  architectureToUnity,
  compileWeb3Block,
  web3ToUnity,
  compileProceduralBlock,
  proceduralToUnity,
  compileRenderingBlock,
  renderingToUnity,
  compileNavigationBlock,
  navigationToUnity,
  compileInputBlock,
  inputToUnity,
} from './DomainBlockCompilerMixin';
import { colorNumbers, screenNumber } from './colorNumbers';
import {
  changes,
  engineClips,
  placed,
  readMoves,
  restOf,
  seenThrough,
  type EngineClip,
  type EngineLine,
  type Rest,
} from './SceneClips';
import { planeLiesFlat } from './ScenePlaces';

import {
  PlatformConditionalCompilerMixin,
  createPlatformTarget,
  type CompilePlatformTarget,
} from './PlatformConditionalCompilerMixin';
import { sizeToTakeBack } from './SceneParts';
import { drawsNothing, isHidden, modelFile, modelPath, shapeName } from './SceneShapes';
import type { GeometryData } from './ProceduralGeometry';
import { otherShape, ROUND_SHAPES } from './unitShapes';

export interface UnityCompilerOptions {
  namespace?: string;
  className?: string;
  useURP?: boolean;
  indent?: string;
  /** When set, emits a `// Provenance Hash:` banner (compile-time overhead bench / Paper 10). */
  provenanceHash?: string;
  /** Optional HoloMap reconstruction samples (MCP export). */
  holomapPointCloud?: HolomapPointCloudPayload;
  /** Target platform for @platform() conditional compilation (Adaptive Platform Layers). */
  platformTarget?: CompilePlatformTarget | string;
}

/** In a scene where something moves. */
const PLAYER = `// === Animations ===
private class HoloLine
{
    public readonly string what;
    public readonly System.Action<float[]> set;
    public readonly float[] times;
    public readonly float[] values;
    public bool plays = true;

    public HoloLine(string what, System.Action<float[]> set, float[] times, float[] values)
    {
        this.what = what;
        this.set = set;
        this.times = times;
        this.values = values;
    }

    public void Show(float time)
    {
        int size = this.values.Length / this.times.Length;
        int next = 0;
        while (next < this.times.Length && this.times[next] < time) next++;
        int after = Mathf.Min(next, this.times.Length - 1);
        int before = Mathf.Max(next - 1, 0);
        float part = after > before ? (time - this.times[before]) / (this.times[after] - this.times[before]) : 0f;
        var now = new float[size];
        for (int i = 0; i < size; i++)
            now[i] = Mathf.Lerp(this.values[before * size + i], this.values[after * size + i], part);
        this.set(now);
    }
}

private class HoloClip
{
    public GameObject thing;
    public string name;
    public float seconds;
    public bool loops;
    public bool playing;
    public float time;
    public HoloLine[] lines;

    public void Show()
    {
        foreach (var line in this.lines) if (line.plays) line.Show(this.time);
    }
}

private readonly System.Collections.Generic.List<HoloClip> holoClips = new System.Collections.Generic.List<HoloClip>();

private void HoloMove(GameObject thing, string name, float seconds, bool loops, bool starts, params HoloLine[] lines)
{
    var clip = new HoloClip { thing = thing, name = name, seconds = seconds, loops = loops, lines = lines };
    holoClips.Add(clip);
    if (starts) HoloBegin(clip);
}

private void HoloBegin(HoloClip clip)
{
    foreach (var line in clip.lines)
    {
        line.plays = true;
        // What a later one moves, an earlier one no longer does.
        foreach (var other in holoClips)
            if (other != clip && other.thing == clip.thing)
                foreach (var one in other.lines) if (one.what == line.what) one.plays = false;
    }
    clip.time = 0f;
    clip.playing = true;
    clip.Show();
}

/// <summary>Starts an animation that waits, such as "Door.open".</summary>
public void PlayAnimation(string name)
{
    foreach (var clip in holoClips) if (clip.name == name && clip.thing != null) HoloBegin(clip);
}

private void Update()
{
    foreach (var clip in holoClips)
    {
        if (!clip.playing || clip.thing == null) continue;
        clip.time += Time.deltaTime;
        if (clip.time >= clip.seconds)
        {
            clip.time = clip.loops && clip.seconds > 0f ? clip.time % clip.seconds : clip.seconds;
            clip.playing = clip.loops;
        }
        clip.Show();
    }
}

private static void HoloSeen(Material paint, float seen)
{
    var color = paint.color;
    color.a = seen;
    paint.color = color;
}

/// <summary>A material one can see through, in the built-in pipeline and in URP.</summary>
private static void HoloSeeThrough(Material paint)
{
    paint.SetFloat("_Mode", 2f);
    paint.SetFloat("_Surface", 1f);
    paint.SetOverrideTag("RenderType", "Transparent");
    paint.SetInt("_SrcBlend", (int)UnityEngine.Rendering.BlendMode.SrcAlpha);
    paint.SetInt("_DstBlend", (int)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
    paint.SetInt("_ZWrite", 0);
    paint.EnableKeyword("_ALPHABLEND_ON");
    paint.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
    paint.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent;
}`.split('\n');

export class UnityCompiler extends CompilerBase {
  protected readonly compilerName = 'UnityCompiler';

  protected override getRequiredCapability(): ANSCapabilityPathValue {
    return ANSCapabilityPath.UNITY;
  }

  private options: UnityCompilerOptions & {
    namespace: string;
    className: string;
    useURP: boolean;
    indent: string;
  };
  private _platformTarget?: CompilePlatformTarget;
  private lines: string[] = [];
  private indentLevel: number = 0;

  constructor(options: UnityCompilerOptions = {}) {
    super();
    this.options = {
      namespace: options.namespace || 'HoloScene',
      className: options.className || 'GeneratedScene',
      useURP: options.useURP ?? true,
      indent: options.indent || '    ',
      provenanceHash: options.provenanceHash ?? '',
      holomapPointCloud: options.holomapPointCloud,
    };
    if (options.platformTarget) {
      this._platformTarget =
        typeof options.platformTarget === 'string'
          ? createPlatformTarget(options.platformTarget as any)
          : options.platformTarget;
    }
  }

  compile(composition: HoloComposition, agentToken: string, outputPath?: string): string {
    // ─── Agent Identity Verification ───────────────────────────────────────
    // Validate agent has permission to:
    // 1. Read HoloComposition AST
    // 2. Generate Unity C# code
    // 3. Write to output path (if specified)
    this.validateCompilerAccess(agentToken, outputPath);

    // Apply @platform() conditional filtering (third compiler slice for
    // Adaptive Platform Layers seed 75 + @platform() RFC implementation).
    if (this._platformTarget) {
      const platformMixin = new PlatformConditionalCompilerMixin();
      composition = platformMixin.filterForPlatform(composition, this._platformTarget);
    }

    // ───────────────────────────────────────────────────────────────────────
    this.lines = [];
    this.indentLevel = 0;
    this.somethingMoves = false;

    this.emit('// Auto-generated by HoloScript UnityCompiler');
    this.emit(
      `// Source: composition "${this.escapeStringValue(composition.name as string, 'CSharp')}"`
    );
    this.emit('// Do not edit manually — regenerate from .holo source');
    if (this.options.provenanceHash) {
      this.emit(`// Provenance Hash: ${this.options.provenanceHash}`);
    }
    this.emit('');
    this.emit('using UnityEngine;');
    this.emit('using UnityEngine.UI;');
    if (composition.timelines?.length) this.emit('using System.Collections;');
    this.emit('');

    this.emit(`namespace ${this.options.namespace}`);
    this.emit('{');
    this.indentLevel++;

    this.emit(`public class ${this.options.className} : MonoBehaviour`);
    this.emit('{');
    this.indentLevel++;

    // State fields
    if (composition.state) {
      this.emit('// === State ===');
      for (const prop of composition.state.properties) {
        const csType = this.toCSharpType(prop.value);
        const csVal = this.toCSharpValue(prop.value);
        this.emit(
          `private ${csType} ${this.escapeStringValue(prop.key as string, 'CSharp')} = ${csVal};`
        );
      }
      this.emit('');
    }

    // Awake method
    this.emit('private void Awake()');
    this.emit('{');
    this.indentLevel++;

    // Environment
    if (composition.environment) {
      this.compileEnvironment(composition.environment);
    }

    // Lights
    if (composition.lights) {
      for (const light of composition.lights) {
        this.compileLight(light);
      }
    }

    // Camera
    if (composition.camera) {
      this.compileCamera(composition.camera);
    }

    // Objects
    if (composition.objects) {
      for (const obj of composition.objects) {
        this.compileObject(obj, 'transform');
      }
    }

    // Spatial groups
    if (composition.spatialGroups) {
      for (const group of composition.spatialGroups) {
        this.compileSpatialGroup(group, 'transform');
      }
    }

    // Audio
    if (composition.audio) {
      for (const audio of composition.audio) {
        this.compileAudio(audio);
      }
    }

    // Zones
    if (composition.zones) {
      for (const zone of composition.zones) {
        this.compileZone(zone);
      }
    }

    // Timelines (as coroutines)
    if (composition.timelines) {
      for (const tl of composition.timelines) {
        if (tl.autoplay) {
          this.emit(`StartCoroutine(${this.sanitizeName(tl.name)}Routine());`);
        }
      }
    }

    this.emitHolomapPointCloudLoader();

    this.indentLevel--;
    this.emit('}');
    this.emit('');

    if (this.somethingMoves) this.emitPlayer();

    // Timeline coroutines
    if (composition.timelines) {
      for (const tl of composition.timelines) {
        this.compileTimeline(tl);
      }
    }

    // Effects (as comments — URP post-processing is config-based)
    if (composition.effects) {
      this.compileEffects(composition.effects);
    }

    // Transitions (as methods)
    if (composition.transitions) {
      for (const tr of composition.transitions) {
        this.compileTransition(tr);
      }
    }

    // UI
    if (composition.ui) {
      this.compileUI(composition.ui);
    }

    // v4.2: Domain Blocks (materials, physics, particles, post-processing, audio, weather)
    this.compileDomainBlocks(composition);

    this.indentLevel--;
    this.emit('}');
    this.indentLevel--;
    this.emit('}');

    return this.lines.join('\n');
  }

  private emitHolomapPointCloudLoader(): void {
    const h = this.options.holomapPointCloud;
    if (!h || h.pointCount < 1) return;

    this.emit('    // --- HoloMap point cloud (base64 → Mesh topology Points) ---');
    this.emit('    {');
    const posLit = this.chunkBase64CSharpLiteral(h.positionsB64);
    const colLit = this.chunkBase64CSharpLiteral(h.colorsB64);
    this.emit(`      string holomapPosB64 = ${posLit};`);
    this.emit(`      string holomapColB64 = ${colLit};`);
    this.emit(`      int holomapN = ${h.pointCount};`);
    this.emit('      byte[] holomapPos = System.Convert.FromBase64String(holomapPosB64);');
    this.emit('      byte[] holomapCol = System.Convert.FromBase64String(holomapColB64);');
    this.emit('      if (holomapPos.Length >= holomapN * 12 && holomapCol.Length >= holomapN * 3)');
    this.emit('      {');
    this.emit('        var holomapGo = new GameObject("HoloMapReconstructionPoints");');
    this.emit('        holomapGo.transform.SetParent(transform, false);');
    this.emit('        var mesh = new Mesh();');
    this.emit('        mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;');
    this.emit('        var verts = new Vector3[holomapN];');
    this.emit('        var cols = new Color32[holomapN];');
    this.emit('        var idx = new int[holomapN];');
    this.emit('        for (int i = 0; i < holomapN; i++)');
    this.emit('        {');
    this.emit('          int p = i * 12; int c = i * 3;');
    this.emit(
      '          verts[i] = new Vector3(System.BitConverter.ToSingle(holomapPos, p), System.BitConverter.ToSingle(holomapPos, p + 4), System.BitConverter.ToSingle(holomapPos, p + 8));'
    );
    this.emit(
      '          cols[i] = new Color32(holomapCol[c], holomapCol[c + 1], holomapCol[c + 2], 255);'
    );
    this.emit('          idx[i] = i;');
    this.emit('        }');
    this.emit('        mesh.vertices = verts;');
    this.emit('        mesh.colors32 = cols;');
    this.emit('        mesh.SetIndices(idx, MeshTopology.Points, 0, true);');
    this.emit('        mesh.RecalculateBounds();');
    this.emit('        var mf = holomapGo.AddComponent<MeshFilter>();');
    this.emit('        mf.sharedMesh = mesh;');
    this.emit('        var mr = holomapGo.AddComponent<MeshRenderer>();');
    this.emit('        var sh = Shader.Find("Universal Render Pipeline/Unlit");');
    this.emit('        if (sh == null) sh = Shader.Find("Unlit/Color");');
    this.emit(
      '        mr.sharedMaterial = sh != null ? new Material(sh) : new Material(Shader.Find("Hidden/InternalErrorShader"));'
    );
    this.emit('      }');
    this.emit('    }');
  }

  /** Concatenated string literals so very large MCP payloads stay valid C#. */
  private chunkBase64CSharpLiteral(b64: string): string {
    const chunk = 4096;
    if (b64.length <= chunk) return `"${b64}"`;
    const parts: string[] = [];
    for (let i = 0; i < b64.length; i += chunk) {
      parts.push(`"${b64.slice(i, i + chunk)}"`);
    }
    return parts.join(' + ');
  }

  private compileDomainBlocks(composition: HoloComposition): void {
    const domainBlocks = composition.domainBlocks ?? [];
    if (domainBlocks.length === 0) return;

    this.emit('');
    this.emit('// === v4.2 Domain Blocks ===');

    let blockIdx = 0;
    const compiled = compileDomainBlocks(
      domainBlocks,
      {
        material: (block) => {
          const mat = compileMaterialBlock(block);
          const prefix = `db${blockIdx++}`;
          return materialToUnity(mat, prefix);
        },
        physics: (block) => {
          const phys = compilePhysicsBlock(block);
          const prefix = `db${blockIdx++}`;
          return physicsToUnity(phys, prefix);
        },
        vfx: (block) => {
          const ps = compileParticleBlock(block);
          const prefix = `db${blockIdx++}`;
          return particlesToUnity(ps, prefix);
        },
        postfx: (block) => {
          const pp = compilePostProcessingBlock(block);
          return postProcessingToUnity(pp);
        },
        audio: (block) => {
          const audio = compileAudioSourceBlock(block);
          const prefix = `db${blockIdx++}`;
          return audioSourceToUnity(audio, prefix);
        },
        weather: (block) => {
          const weather = compileWeatherBlock(block);
          return weatherToUnity(weather);
        },
        narrative: (block) => {
          const narr = compileNarrativeBlock(block);
          return narrativeToUnity(narr);
        },
        payment: (block) => {
          const pay = compilePaymentBlock(block);
          return paymentToUnity(pay);
        },
        healthcare: (block) => {
          const h = compileHealthcareBlock(block);
          return healthcareToUnity(h);
        },
        robotics: (block) => {
          const r = compileRoboticsBlock(block);
          return roboticsToUnity(r);
        },
        iot: (block) => iotToUnity(compileIoTBlock(block)),
        dataviz: (block) => datavizToUnity(compileDataVizBlock(block)),
        education: (block) => educationToUnity(compileEducationBlock(block)),
        music: (block) => musicToUnity(compileMusicBlock(block)),
        architecture: (block) => architectureToUnity(compileArchitectureBlock(block)),
        web3: (block) => web3ToUnity(compileWeb3Block(block)),
        procedural: (block) => proceduralToUnity(compileProceduralBlock(block)),
        rendering: (block) => renderingToUnity(compileRenderingBlock(block)),
        navigation: (block) => navigationToUnity(compileNavigationBlock(block)),
        input: (block) => inputToUnity(compileInputBlock(block)),
      },
      (block) =>
        `// Domain block: ${block.domain}/${block.keyword} "${this.escapeStringValue(block.name as string, 'CSharp')}"`
    );

    for (const line of compiled) {
      for (const l of line.split('\n')) {
        this.emit(l);
      }
    }
  }

  private compileEnvironment(env: HoloEnvironment): void {
    this.emit('// === Environment ===');
    for (const prop of env.properties) {
      if (prop.key === 'preset' || prop.key === 'skybox') {
        this.emit(`RenderSettings.skybox = Resources.Load<Material>("Skybox/${prop.value}");`);
      } else if (prop.key === 'fog' && typeof prop.value === 'object') {
        const fog = prop.value as Record<string, any>;
        this.emit('RenderSettings.fog = true;');
        if (fog.color) this.emit(`RenderSettings.fogColor = ${this.toColor(fog.color)};`);
        if (fog.near !== undefined) this.emit(`RenderSettings.fogStartDistance = ${fog.near}f;`);
        if (fog.far !== undefined) this.emit(`RenderSettings.fogEndDistance = ${fog.far}f;`);
      } else if (prop.key === 'ambient_light') {
        this.emit(`RenderSettings.ambientIntensity = ${prop.value}f;`);
      }
    }
    this.emit('');
  }

  private compileLight(light: HoloLight): void {
    const varName = this.sanitizeName(light.name);
    this.emit(`// Light: ${this.escapeStringValue(light.name as string, 'CSharp')}`);
    this.emit(
      `var ${varName}GO = new GameObject("${this.escapeStringValue(light.name as string, 'CSharp')}");`
    );
    this.emit(`${varName}GO.transform.SetParent(transform, false);`);
    this.emit(`var ${varName} = ${varName}GO.AddComponent<Light>();`);

    const typeMap: Record<string, string> = {
      directional: 'LightType.Directional',
      point: 'LightType.Point',
      spot: 'LightType.Spot',
      area: 'LightType.Area',
    };
    this.emit(`${varName}.type = ${typeMap[light.lightType] || 'LightType.Directional'};`);

    for (const prop of light.properties) {
      if (prop.key === 'color') {
        this.emit(`${varName}.color = ${this.toColor(prop.value)};`);
      } else if (prop.key === 'intensity') {
        this.emit(`${varName}.intensity = ${prop.value}f;`);
      } else if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}GO.transform.position = ${this.toVector3(prop.value)};`);
      } else if (prop.key === 'cast_shadow' || prop.key === 'castShadow') {
        this.emit(
          `${varName}.shadows = ${prop.value ? 'LightShadows.Soft' : 'LightShadows.None'};`
        );
      } else if (prop.key === 'angle') {
        this.emit(`${varName}.spotAngle = ${(prop.value as number) * (180 / Math.PI)}f;`);
      } else if (prop.key === 'distance') {
        this.emit(`${varName}.range = ${prop.value}f;`);
      }
    }
    this.emit('');
  }

  private compileCamera(camera: HoloCamera): void {
    this.emit('// === Camera ===');
    this.emit('var cam = Camera.main;');
    this.emit(`cam.fieldOfView = ${this.findProp(camera.properties, 'fov') || 60}f;`);
    const pos = this.findProp(camera.properties, 'position');
    if (pos) this.emit(`cam.transform.position = ${this.toVector3(pos)};`);
    const lookAt =
      this.findProp(camera.properties, 'look_at') || this.findProp(camera.properties, 'lookAt');
    if (lookAt) this.emit(`cam.transform.LookAt(${this.toVector3(lookAt)});`);
    const near = this.findProp(camera.properties, 'near');
    if (near) this.emit(`cam.nearClipPlane = ${near}f;`);
    const far = this.findProp(camera.properties, 'far');
    if (far) this.emit(`cam.farClipPlane = ${far}f;`);
    this.emit('');
  }

  private compileObject(obj: HoloObjectDecl, parentVar: string): void {
    const varName = this.sanitizeName(obj.name);
    const meshType =
      this.findObjProp(obj, 'geometry') ||
      this.findObjProp(obj, 'mesh') ||
      this.findObjProp(obj, 'type') ||
      'cube';
    const isText = meshType === 'text';
    const isSparkles = meshType === 'sparkles';
    const file = modelFile(obj);
    const isModel =
      !!file ||
      meshType === 'model' ||
      !!this.findObjProp(obj, 'model') ||
      !!this.findObjProp(obj, 'src') ||
      !!this.findObjProp(obj, 'source');

    this.emit(`// Object: ${this.escapeStringValue(obj.name as string, 'CSharp')}`);
    let drawn = `${varName}GO`;
    const nothing = drawsNothing(obj);

    if (isText) {
      this.emit(
        `var ${varName}GO = new GameObject("${this.escapeStringValue(obj.name as string, 'CSharp')}");`
      );
      this.emit(`${varName}GO.transform.SetParent(${parentVar}, false);`);
      this.emit(`var ${varName}TM = ${varName}GO.AddComponent<TextMesh>();`);
      const text = this.findObjProp(obj, 'text');
      if (text)
        this.emit(`${varName}TM.text = "${this.escapeStringValue(String(text), 'CSharp')}";`);
      const fontSize = this.findObjProp(obj, 'font_size');
      if (fontSize) this.emit(`${varName}TM.fontSize = ${Math.round((fontSize as number) * 100)};`);
      const color = this.findObjProp(obj, 'color');
      if (color) this.emit(`${varName}TM.color = ${this.toColor(color)};`);
    } else if (isModel) {
      const src =
        file ||
        this.findObjProp(obj, 'model') ||
        this.findObjProp(obj, 'src') ||
        this.findObjProp(obj, 'source');
      if (src) {
        // Unity's own names for what is in Resources have no ending.
        const path = `Models/${this.escapeStringValue(modelPath(String(src)).replace(file ? /\.\w+$/ : '', ''), 'CSharp')}`;
        const found = `Resources.Load<GameObject>("${path}")`;
        this.emit(
          `var ${varName}GO = ${found} != null ? Instantiate(${found}) : new GameObject();`
        );
        this.emit(
          `if (${found} == null) Debug.LogWarning("The 3D model Resources/${path} is not in this project");`
        );
      } else {
        this.emit(`// WARNING: geometry "model" without source — placeholder cube`);
        this.emit(`var ${varName}GO = GameObject.CreatePrimitive(PrimitiveType.Cube);`);
      }
      this.emit(`${varName}GO.name = "${this.escapeStringValue(obj.name as string, 'CSharp')}";`);
      this.emit(`${varName}GO.transform.SetParent(${parentVar}, false);`);
    } else if (isSparkles) {
      this.emit(
        `// Sparkles: use ParticleSystem for "${this.escapeStringValue(obj.name as string, 'CSharp')}"`
      );
      this.emit(
        `var ${varName}GO = new GameObject("${this.escapeStringValue(obj.name as string, 'CSharp')}");`
      );
      this.emit(`${varName}GO.transform.SetParent(${parentVar}, false);`);
      this.emit(`${varName}GO.AddComponent<ParticleSystem>();`);
    } else if (nothing) {
      this.emit(
        `var ${varName}GO = new GameObject("${this.escapeStringValue(obj.name as string, 'CSharp')}");`
      );
      this.emit(`${varName}GO.transform.SetParent(${parentVar}, false);`);
    } else {
      const primitiveMap: Record<string, string> = {
        cube: 'PrimitiveType.Cube',
        sphere: 'PrimitiveType.Sphere',
        cylinder: 'PrimitiveType.Cylinder',
        plane: 'PrimitiveType.Plane',
        capsule: 'PrimitiveType.Capsule',
      };
      const shape = shapeName(meshType);
      const primitive = primitiveMap[shape] || 'PrimitiveType.Cube';
      // Unity has no word for these, so it is given their triangles.
      const triangles = ['cone', 'torus'].includes(shape)
        ? ROUND_SHAPES[shape]([1, 1, 1])
        : otherShape(shape, this.findObjProp(obj, 'radius'));
      if (typeof meshType === 'string' && !primitiveMap[shape] && !triangles) {
        this.emit(
          `// WARNING: Unity has no "${this.escapeStringValue(meshType, 'CSharp')}" of its own — placeholder cube`
        );
      }
      const fitted = this.fitOf(obj, primitive);
      this.emit(
        fitted
          ? `var ${varName}GO = new GameObject();`
          : `var ${varName}GO = GameObject.CreatePrimitive(${primitive});`
      );
      this.emit(`${varName}GO.name = "${this.escapeStringValue(obj.name as string, 'CSharp')}";`);
      this.emit(`${varName}GO.transform.SetParent(${parentVar}, false);`);
      if (fitted) {
        this.emit(`var ${varName}Shape = GameObject.CreatePrimitive(${primitive});`);
        this.emit(`${varName}Shape.transform.SetParent(${varName}GO.transform, false);`);
        drawn = `${varName}Shape`;
        for (const line of fitted) this.emit(`${varName}Shape.transform.${line};`);
      }
      if (triangles) this.emitTriangles(varName, triangles);
    }

    // Position, rotation, scale
    const pos = this.findObjProp(obj, 'position');
    if (isHidden(obj)) this.emit(`${varName}GO.SetActive(false);`);
    // A word for a place on a screen, such as "top-left", is no place in a scene.
    if (pos && typeof pos !== 'string')
      this.emit(`${varName}GO.transform.localPosition = ${this.toVector3(pos)};`);
    const rot = this.findObjProp(obj, 'rotation');
    if (rot) this.emitTurn(`${varName}GO`, rot);
    const scale = this.findObjProp(obj, 'scale');
    if (scale) this.emit(`${varName}GO.transform.localScale = ${this.toVector3(scale)};`);
    const size = this.findObjProp(obj, 'size');
    if (size && !isText) {
      if (Array.isArray(size)) {
        this.emit(`${varName}GO.transform.localScale = ${this.toVector3(size)};`);
      } else {
        this.emit(`${varName}GO.transform.localScale = Vector3.one * ${size}f;`);
      }
    }

    const moves = readMoves(obj);
    const rest = restOf(obj.properties, (!isText && size) || scale);
    const clips = moves ? engineClips({ of: obj, name: obj.name, moves, rest }) : [];
    const hasLooks = !nothing && !isText && !isModel && !isSparkles;
    const looksChange =
      hasLooks && changes(moves, 'color', 'opacity', 'emissive', 'emissiveIntensity');

    // Material
    const material = this.findObjProp(obj, 'material');
    const ownColor = this.findObjProp(obj, 'color');
    const hasBlock = material && typeof material === 'object';
    if ((hasBlock || ownColor || looksChange) && hasLooks) {
      this.emit(`var ${varName}Mat = ${drawn}.GetComponent<Renderer>().material;`);
      const mat = (hasBlock ? material : {}) as Record<string, any>;
      // A colour of the object itself wins over that of its material.
      const color = ownColor || mat.color || mat.baseColor;
      const metalness = mat.metalness ?? mat.metallic;
      if (color) this.emit(`${varName}Mat.color = ${this.toColor(color)};`);
      if (mat.roughness !== undefined)
        this.emit(`${varName}Mat.SetFloat("_Smoothness", ${1 - mat.roughness}f);`);
      if (metalness !== undefined) this.emit(`${varName}Mat.SetFloat("_Metallic", ${metalness}f);`);
      if (mat.emissive) {
        this.emit(`${varName}Mat.EnableKeyword("_EMISSION");`);
        this.emit(`${varName}Mat.SetColor("_EmissionColor", ${this.toColor(mat.emissive)});`);
      }
    }
    const paint = isText ? `${varName}TM` : looksChange ? `${varName}Mat` : '';
    this.emitClips(`${varName}GO`, paint, clips, rest);

    // Physics traits
    if (obj.traits) {
      for (const trait of obj.traits) {
        if (trait.name === 'collidable') {
          if (!nothing) this.emit(`// Collider already present from primitive`);
        } else if (trait.name === 'physics' || trait.name === 'grabbable') {
          // Two bodies in one thing, or two variables of one name, are refused.
          const body = obj.traits.find(({ name }) => name === 'physics' || name === 'grabbable');
          const mass = trait.config?.mass;
          if (trait !== body) {
            if (mass) this.emit(`${varName}RB.mass = ${mass}f;`);
            continue;
          }
          this.emit(`var ${varName}RB = ${varName}GO.AddComponent<Rigidbody>();`);
          if (mass) this.emit(`${varName}RB.mass = ${mass}f;`);
          if (placed(clips)) this.emit(`${varName}RB.isKinematic = true;`);
        } else if (trait.name === 'portal') {
          this.emit(
            `// Portal: "${trait.config?.destination}" — implement via SceneManager.LoadScene()`
          );
        }
        // Environment Understanding
        else if (trait.name === 'plane_detection') {
          this.emit(`// @plane_detection — AR Foundation: ARPlaneManager`);
          this.emit(`// ${varName}GO.AddComponent<UnityEngine.XR.ARFoundation.ARPlaneManager>();`);
        } else if (trait.name === 'mesh_detection') {
          this.emit(`// @mesh_detection — AR Foundation: ARMeshManager`);
        } else if (trait.name === 'anchor') {
          this.emit(`// @anchor — AR Foundation: ARAnchorManager`);
        } else if (trait.name === 'persistent_anchor' || trait.name === 'shared_anchor') {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — Azure Spatial Anchors or AR Foundation`
          );
        } else if (trait.name === 'occlusion') {
          this.emit(`// @occlusion — AR Foundation: AROcclusionManager`);
        } else if (trait.name === 'light_estimation') {
          this.emit(
            `// @light_estimation — AR Foundation: ARCameraManager.requestedLightEstimation`
          );
        } else if (
          trait.name === 'geospatial' ||
          trait.name === 'geospatial_anchor' ||
          trait.name === 'terrain_anchor' ||
          trait.name === 'rooftop_anchor'
        ) {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — ARCore Geospatial API`
          );
        }
        // Physics Expansion
        else if (trait.name === 'cloth') {
          this.emit(`var ${varName}Cloth = ${varName}GO.AddComponent<Cloth>();`);
          if (trait.config?.stiffness)
            this.emit(`${varName}Cloth.stretchingStiffness = ${trait.config.stiffness}f;`);
          if (trait.config?.damping)
            this.emit(`${varName}Cloth.damping = ${trait.config.damping}f;`);
        } else if (trait.name === 'wind') {
          this.emit(`var ${varName}Wind = ${varName}GO.AddComponent<WindZone>();`);
          if (trait.config?.strength)
            this.emit(`${varName}Wind.windMain = ${trait.config.strength}f;`);
          if (trait.config?.turbulence)
            this.emit(`${varName}Wind.windTurbulence = ${trait.config.turbulence}f;`);
        } else if (
          trait.name === 'fluid' ||
          trait.name === 'soft_body' ||
          trait.name === 'rope' ||
          trait.name === 'chain' ||
          trait.name === 'buoyancy' ||
          trait.name === 'destruction'
        ) {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — custom physics: ${JSON.stringify(trait.config || {})}`
          );
        }
        // Spatial Audio
        else if (trait.name === 'reverb_zone') {
          this.emit(`var ${varName}Reverb = ${varName}GO.AddComponent<AudioReverbZone>();`);
          if (trait.config?.decay_time)
            this.emit(`${varName}Reverb.decayTime = ${trait.config.decay_time}f;`);
        } else if (trait.name === 'audio_occlusion') {
          this.emit(`${varName}GO.AddComponent<AudioLowPassFilter>();`);
          this.emit(`// @audio_occlusion — raycast-based low-pass filter`);
        } else if (
          trait.name === 'ambisonics' ||
          trait.name === 'hrtf' ||
          trait.name === 'audio_portal' ||
          trait.name === 'audio_material' ||
          trait.name === 'head_tracked_audio'
        ) {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — spatial audio: ${JSON.stringify(trait.config || {})}`
          );
        }
        // Volumetric Content
        else if (
          trait.name === 'gaussian_splat' ||
          trait.name === 'nerf' ||
          trait.name === 'volumetric_video' ||
          trait.name === 'point_cloud' ||
          trait.name === 'photogrammetry'
        ) {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — volumetric renderer: ${JSON.stringify(trait.config || {})}`
          );
        }
        // Input Modalities
        else if (trait.name === 'eye_tracking') {
          this.emit(`// @eye_tracking — XR Interaction Toolkit: XREyeInteractor`);
        } else if (trait.name === 'hand_tracking') {
          this.emit(`// @hand_tracking — XR Hands: XRHandTrackingSubsystem`);
        } else if (trait.name === 'body_tracking') {
          this.emit(`// @body_tracking — XR Body Tracking subsystem`);
        } else if (trait.name === 'face_tracking') {
          this.emit(`// @face_tracking — AR Foundation: ARFaceManager`);
        }
        // Accessibility
        else if (trait.name === 'accessible') {
          this.emit(
            `// @accessible(role: "${trait.config?.role || 'generic'}") — Unity Accessibility`
          );
        }
        // V43 AI/XR Traits
        else if (trait.name === 'spatial_persona' || trait.name === 'shareplay') {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — visionOS-specific; use Mirror/Photon for Unity multiplayer`
          );
        } else if (trait.name === 'object_tracking') {
          this.emit(`// @object_tracking — AR Foundation: ARTrackedObjectManager`);
        } else if (trait.name === 'scene_reconstruction') {
          this.emit(`// @scene_reconstruction — AR Foundation: ARMeshManager`);
        } else if (trait.name === 'eye_tracked') {
          this.emit(`// @eye_tracked — XR Interaction Toolkit: XREyeInteractor`);
        } else if (trait.name === 'eye_hand_fusion') {
          this.emit(`// @eye_hand_fusion — combine XREyeInteractor + XRHandInteractorController`);
        } else if (trait.name === 'controlnet') {
          const model = trait.config?.model || 'canny';
          this.emit(`// @controlnet(model: "${model}") — route to inference API or Unity Sentis`);
        } else if (trait.name === 'ai_texture_gen') {
          const style = trait.config?.style || 'photorealistic';
          this.emit(`// @ai_texture_gen(style: "${style}") — Unity Sentis or external API`);
        } else if (trait.name === 'diffusion_realtime') {
          this.emit(`// @diffusion_realtime — Unity Sentis real-time diffusion pipeline`);
        } else if (trait.name === 'ai_upscaling') {
          const factor = trait.config?.factor || 2;
          this.emit(`// @ai_upscaling(${factor}x) — Unity Sentis super-resolution model`);
        } else if (trait.name === 'ai_inpainting') {
          this.emit(`// @ai_inpainting — Unity Sentis or API-based inpainting`);
        } else if (trait.name === 'neural_link' || trait.name === 'neural_forge') {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — ${JSON.stringify(trait.config || {})}`
          );
        } else if (
          trait.name === 'embedding_search' ||
          trait.name === 'ai_npc_brain' ||
          trait.name === 'vector_db'
        ) {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — AI knowledge: use external service or on-device model`
          );
        } else if (trait.name === 'vision' || trait.name === 'ai_vision') {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')} — Unity Barracuda / Sentis vision model`
          );
        } else if (trait.name === 'spatial_awareness') {
          this.emit(`// @spatial_awareness — AR Foundation scene understanding`);
        } else if (trait.name === 'neural_animation') {
          this.emit(`// @neural_animation — Motion Matching (com.unity.animation.rigging)`);
        }
        // Catch-all for remaining expansion traits
        else {
          this.emit(
            `// @${this.escapeStringValue(trait.name as string, 'CSharp')}: ${JSON.stringify(trait.config || {})}`
          );
        }
      }
    }

    // Children
    if (obj.children?.length) {
      let holder = `${varName}GO.transform`;
      const own = sizeToTakeBack((!isText && size) || scale, this.findObjProp(obj, 'scale_parts'));
      if (own) {
        // A part keeps its own size (SceneParts.ts).
        const name = `${this.escapeStringValue(obj.name as string, 'CSharp')} parts`;
        this.emit(`var ${varName}Parts = new GameObject("${name}");`);
        this.emit(`${varName}Parts.transform.SetParent(${holder}, false);`);
        this.emit(
          `${varName}Parts.transform.localScale = new Vector3(${own.map((n) => `1f / ${n}f`).join(', ')});`
        );
        holder = `${varName}Parts.transform`;
      }
      for (const child of obj.children) this.compileObject(child, holder);
    }

    this.emit('');
  }

  private compileSpatialGroup(group: HoloSpatialGroup, parentVar: string): void {
    const varName = this.sanitizeName(group.name);
    this.emit(`// Spatial Group: ${this.escapeStringValue(group.name as string, 'CSharp')}`);
    this.emit(
      `var ${varName}GO = new GameObject("${this.escapeStringValue(group.name as string, 'CSharp')}");`
    );
    this.emit(`${varName}GO.transform.SetParent(${parentVar}, false);`);

    for (const prop of group.properties) {
      if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}GO.transform.localPosition = ${this.toVector3(prop.value)};`);
      } else if (prop.key === 'rotation' && Array.isArray(prop.value)) {
        this.emitTurn(`${varName}GO`, prop.value);
      } else if (prop.key === 'scale' && prop.value) {
        this.emit(`${varName}GO.transform.localScale = ${this.toVector3(prop.value)};`);
      }
    }
    const { properties, name } = group;
    const moves = readMoves({ properties });
    const rest = restOf(properties, this.findProp(properties, 'scale'));
    if (moves)
      this.emitClips(`${varName}GO`, '', engineClips({ of: group, name, moves, rest }), rest);

    for (const obj of group.objects) {
      this.compileObject(obj, `${varName}GO.transform`);
    }

    if (group.groups) {
      for (const sub of group.groups) {
        this.compileSpatialGroup(sub, `${varName}GO.transform`);
      }
    }

    this.emit('');
  }

  private compileAudio(audio: HoloAudio): void {
    const varName = this.sanitizeName(audio.name);
    this.emit(`// Audio: ${this.escapeStringValue(audio.name as string, 'CSharp')}`);
    this.emit(
      `var ${varName}GO = new GameObject("${this.escapeStringValue(audio.name as string, 'CSharp')}");`
    );
    this.emit(`${varName}GO.transform.SetParent(transform, false);`);
    this.emit(`var ${varName}AS = ${varName}GO.AddComponent<AudioSource>();`);

    for (const prop of audio.properties) {
      if (prop.key === 'src' || prop.key === 'source') {
        this.emit(`${varName}AS.clip = Resources.Load<AudioClip>("Audio/${prop.value}");`);
      } else if (prop.key === 'volume') {
        this.emit(`${varName}AS.volume = ${prop.value}f;`);
      } else if (prop.key === 'loop') {
        this.emit(`${varName}AS.loop = ${prop.value};`);
      } else if (prop.key === 'spatial') {
        this.emit(`${varName}AS.spatialBlend = ${prop.value ? '1.0f' : '0.0f'};`);
      } else if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}GO.transform.position = ${this.toVector3(prop.value)};`);
      } else if (prop.key === 'distance') {
        this.emit(`${varName}AS.maxDistance = ${prop.value}f;`);
      }
    }
    this.emit(`${varName}AS.Play();`);
    this.emit('');
  }

  private compileZone(zone: HoloZone): void {
    const varName = this.sanitizeName(zone.name);
    this.emit(`// Zone: ${this.escapeStringValue(zone.name as string, 'CSharp')}`);
    this.emit(
      `var ${varName}GO = new GameObject("${this.escapeStringValue(zone.name as string, 'CSharp')}");`
    );
    this.emit(`${varName}GO.transform.SetParent(transform, false);`);

    for (const prop of zone.properties) {
      if (prop.key === 'position' && Array.isArray(prop.value)) {
        this.emit(`${varName}GO.transform.position = ${this.toVector3(prop.value)};`);
      } else if (prop.key === 'shape' && prop.value === 'box') {
        this.emit(`var ${varName}Col = ${varName}GO.AddComponent<BoxCollider>();`);
        this.emit(`${varName}Col.isTrigger = true;`);
      } else if (prop.key === 'shape' && prop.value === 'sphere') {
        this.emit(`var ${varName}Col = ${varName}GO.AddComponent<SphereCollider>();`);
        this.emit(`${varName}Col.isTrigger = true;`);
      } else if (prop.key === 'size' && Array.isArray(prop.value)) {
        this.emit(
          `${varName}GO.GetComponent<Collider>().bounds.size == ${this.toVector3(prop.value)}; // Set via scale`
        );
      } else if (prop.key === 'radius') {
        this.emit(`${varName}GO.GetComponent<SphereCollider>().radius = ${prop.value}f;`);
      }
    }

    if (zone.handlers?.length) {
      this.emit(
        `// Zone handlers: ${zone.handlers.map((h) => h.event).join(', ')} — implement via OnTriggerEnter/Exit`
      );
    }
    this.emit('');
  }

  private compileTimeline(timeline: HoloTimeline): void {
    const varName = this.sanitizeName(timeline.name);
    this.emit(`private IEnumerator ${varName}Routine()`);
    this.emit('{');
    this.indentLevel++;

    let lastTime = 0;
    for (const entry of timeline.entries) {
      const delay = entry.time - lastTime;
      if (delay > 0) {
        this.emit(`yield return new WaitForSeconds(${delay}f);`);
      }

      if (entry.action.kind === 'animate') {
        this.emit(`// Animate "${entry.action.target}" — use DOTween or AnimationCurve`);
        const props = entry.action.properties;
        for (const [key, value] of Object.entries(props)) {
          this.emit(`// ${key}: ${JSON.stringify(value)}`);
        }
      } else if (entry.action.kind === 'emit') {
        this.emit(`// Emit event: "${entry.action.event}"`);
      } else if (entry.action.kind === 'call') {
        this.emit(`// Call: ${entry.action.method}(${entry.action.args?.join(', ') || ''})`);
      }

      lastTime = entry.time;
    }

    if (timeline.loop) {
      this.emit(`StartCoroutine(${varName}Routine()); // loop`);
    }

    this.indentLevel--;
    this.emit('}');
    this.emit('');
  }

  private compileEffects(effects: HoloEffects): void {
    this.emit('// === Post-Processing (configure via URP Volume) ===');
    for (const effect of effects.effects) {
      this.emit(`// Effect: ${effect.effectType} — ${JSON.stringify(effect.properties)}`);
    }
    this.emit('');
  }

  private compileTransition(tr: HoloTransition): void {
    const varName = this.sanitizeName(tr.name);
    this.emit(`public void ${varName}()`);
    this.emit('{');
    this.indentLevel++;

    for (const prop of tr.properties) {
      if (prop.key === 'target') {
        this.emit(`// Load scene: "${prop.value}"`);
        this.emit(`UnityEngine.SceneManagement.SceneManager.LoadScene("${prop.value}");`);
      } else if (prop.key === 'effect') {
        this.emit(`// Transition effect: ${prop.value}`);
      } else if (prop.key === 'duration') {
        this.emit(`// Duration: ${prop.value}s`);
      }
    }

    this.indentLevel--;
    this.emit('}');
    this.emit('');
  }

  private compileUI(ui: HoloUI): void {
    this.emit('// === UI Setup ===');
    this.emit('// Create Canvas for HUD overlay');
    this.emit('var canvasGO = new GameObject("HoloUI");');
    this.emit('canvasGO.transform.SetParent(transform, false);');
    this.emit('var canvas = canvasGO.AddComponent<Canvas>();');
    this.emit('canvas.renderMode = RenderMode.ScreenSpaceOverlay;');
    this.emit('canvasGO.AddComponent<CanvasScaler>();');
    this.emit('');

    for (const el of ui.elements) {
      const varName = this.sanitizeName(el.name);
      const elType = el.properties.find((p) => p.key === 'type')?.value;

      this.emit(
        `// UI Element: ${this.escapeStringValue(el.name as string, 'CSharp')} (${elType})`
      );
      this.emit(
        `var ${varName}GO = new GameObject("${this.escapeStringValue(el.name as string, 'CSharp')}");`
      );
      this.emit(`${varName}GO.transform.SetParent(canvasGO.transform, false);`);

      if (elType === 'text') {
        this.emit(`var ${varName}Text = ${varName}GO.AddComponent<Text>();`);
        const text = el.properties.find((p) => p.key === 'text')?.value;
        if (text)
          this.emit(`${varName}Text.text = "${this.escapeStringValue(String(text), 'CSharp')}";`);
      } else if (elType === 'progress') {
        this.emit(`var ${varName}Slider = ${varName}GO.AddComponent<Slider>();`);
      }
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

  /** Puts a shape of these triangles where the cube was. The cube's collider stays around it. */
  private emitTriangles(varName: string, { positions, normals, indices }: GeometryData): void {
    const threes = (numbers: Float32Array) =>
      Array.from({ length: numbers.length / 3 }, (_, i) => {
        const three = Array.from(
          numbers.subarray(i * 3, i * 3 + 3),
          (n) => `${Number(n.toFixed(5)) + 0}f`
        );
        return `new Vector3(${three.join(', ')})`;
      }).join(', ');
    this.emit(`var ${varName}Mesh = new Mesh();`);
    this.emit(`${varName}Mesh.vertices = new Vector3[] { ${threes(positions)} };`);
    this.emit(`${varName}Mesh.normals = new Vector3[] { ${threes(normals)} };`);
    this.emit(`${varName}Mesh.triangles = new int[] { ${indices.join(', ')} };`);
    this.emit(`${varName}Mesh.RecalculateBounds();`);
    this.emit(`${varName}GO.GetComponent<MeshFilter>().mesh = ${varName}Mesh;`);
  }

  /** Whether anything written so far moves, and the class needs what plays it. */
  private somethingMoves = false;

  /** How a thing moves. `paint` is the material or the text that its looks are in, if any. */
  private emitClips(go: string, paint: string, clips: EngineClip[], rest: Rest): void {
    const isText = paint.endsWith('TM');
    const list = (values: number[]) => values.map((n) => `${Number(n.toFixed(6)) + 0}f`).join(', ');
    if (paint && !isText) {
      if (seenThrough(clips)) {
        this.emit(`HoloSeeThrough(${paint});`);
        if (rest.opacity) this.emit(`HoloSeen(${paint}, ${list(rest.opacity)});`);
      }
      if (clips.some(({ lines }) => lines.some(({ what }) => what === 'glow'))) {
        const color = (rest.emissive ?? [0, 0, 0]).map(screenNumber);
        const strength = rest.emissiveIntensity ?? [1];
        this.emit(`${paint}.EnableKeyword("_EMISSION");`);
        this.emit(
          `${paint}.SetColor("_EmissionColor", new Color(${list(color)}) * ${list(strength)});`
        );
      }
    }
    const sets: Record<EngineLine, string> = {
      position: `${go}.transform.localPosition = new Vector3(v[0], v[1], v[2])`,
      turn: `${go}.transform.localRotation = new Quaternion(v[0], v[1], v[2], v[3]).normalized`,
      scale: `${go}.transform.localScale = new Vector3(v[0], v[1], v[2])`,
      color: paint && `${paint}.color = new Color(v[0], v[1], v[2], v[3])`,
      seen: isText
        ? `${paint}.color = new Color(${paint}.color.r, ${paint}.color.g, ${paint}.color.b, v[0])`
        : paint && `HoloSeen(${paint}, v[0])`,
      glow:
        paint && !isText
          ? `${paint}.SetColor("_EmissionColor", new Color(v[0], v[1], v[2]) * v[3])`
          : '',
    };
    for (const { name, seconds, starts, loops, lines } of clips) {
      const seen = lines.filter(({ what }) => sets[what]);
      if (!seen.length) continue;
      this.somethingMoves = true;
      this.emit(
        `HoloMove(${go}, "${this.escapeStringValue(name, 'CSharp')}", ${list([seconds])}, ${loops}, ${starts},`
      );
      this.indentLevel++;
      seen.forEach(({ what, track: { times, values } }, i) => {
        // What writes the colour also writes how much is seen, so they are one kind.
        const kind = what === 'seen' ? 'color' : what;
        this.emit(`new HoloLine("${kind}", v => ${sets[what]},`);
        this.emit(`  new float[] { ${list(times)} },`);
        this.emit(`  new float[] { ${list(values.flat())} })${i < seen.length - 1 ? ',' : ');'}`);
      });
      this.indentLevel--;
    }
  }

  /** What plays the clips. Some writes, such as that of a colour, are not in Unity's own clips. */
  private emitPlayer(): void {
    for (const line of PLAYER) {
      if (line) this.emit(line);
      else this.lines.push('');
    }
    this.lines.push('');
  }

  /** Unity's own angles turn about Z, then X, then Y, and HoloScript's about Z, then Y, then X. */
  private emitTurn(go: string, turn: HoloValue): void {
    if (!Array.isArray(turn) || turn.filter(Boolean).length < 2) {
      this.emit(`${go}.transform.localEulerAngles = ${this.toVector3(turn)};`);
      return;
    }
    const [x, y, z] = turn;
    const steps = [`${x}f, 0f, 0f`, `0f, ${y}f, 0f`, `0f, 0f, ${z}f`];
    this.emit(
      `${go}.transform.localRotation = ${steps.map((step) => `Quaternion.Euler(${step})`).join(' * ')};`
    );
  }

  /**
   * What makes a shape of Unity's own one unit large and face the right way: its cylinder and
   * capsule are two units high, its plane ten wide. The shape is then inside the thing, so that
   * nothing else in the thing is fitted with it.
   */
  private fitOf(obj: HoloObjectDecl, primitive: string): string[] | undefined {
    if (primitive === 'PrimitiveType.Cylinder' || primitive === 'PrimitiveType.Capsule') {
      return ['localScale = new Vector3(1f, 0.5f, 1f)'];
    }
    if (primitive !== 'PrimitiveType.Plane') return undefined;
    const prop = (key: string) => this.findObjProp(obj, key);
    const [height, rotation, scale] = [
      prop('height'),
      prop('rotation'),
      prop('size') || prop('scale'),
    ];
    const [wide, high] = [prop('width'), height].map((n) => (typeof n === 'number' ? n : 1) / 10);
    // It lies and faces up. Tipped a quarter turn about x it stands and faces +z.
    return [
      `localScale = new Vector3(${wide}f, 1f, ${high}f)`,
      ...(planeLiesFlat({ height, rotation, scale })
        ? []
        : ['localEulerAngles = new Vector3(90f, 0f, 0f)']),
    ];
  }

  private toVector3(arr: HoloValue): string {
    if (Array.isArray(arr) && arr.length >= 3) {
      return `new Vector3(${arr[0]}f, ${arr[1]}f, ${arr[2]}f)`;
    }
    if (Array.isArray(arr) && arr.length === 2) {
      return `new Vector2(${arr[0]}f, ${arr[1]}f)`;
    }
    return `new Vector3(${arr}f, ${arr}f, ${arr}f)`;
  }

  private toColor(value: HoloValue): string {
    const rgb = colorNumbers(value);
    if (rgb) return `new Color(${rgb.map((n) => `${n.toFixed(3)}f`).join(', ')})`;
    return `Color.white`;
  }

  private toCSharpType(value: HoloValue): string {
    if (typeof value === 'number') return Number.isInteger(value) ? 'int' : 'float';
    if (typeof value === 'boolean') return 'bool';
    if (typeof value === 'string') return 'string';
    if (Array.isArray(value)) return 'object[]';
    return 'object';
  }

  private toCSharpValue(value: HoloValue): string {
    if (typeof value === 'number') return Number.isInteger(value) ? `${value}` : `${value}f`;
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'string') return `"${this.escapeStringValue(value, 'CSharp')}"`;
    if (value === null) return 'null';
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
