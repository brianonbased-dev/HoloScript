/**
 * Runs the Unity and Godot files we write, line by line, with stand-ins for what the engines give
 * them. It knows as much of C# and GDScript as those files use, and nothing of drawing. It shows
 * where things are and what they look like at a moment, not that the engine itself takes the file.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** Anything a stand-in does not know can be read, set and called, and does nothing. */
const loose = <T extends object>(own: T): T & Any =>
  new Proxy(own as Any, {
    get: (of, key) => {
      if (key in of || typeof key === 'symbol') return of[key];
      return () => undefined;
    },
  });
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

export interface Played {
  /** Seconds go by, a frame at a time. */
  wait(seconds: number): void;
  start(clip: string): void;
  /** A thing by its name. */
  thing(name: string): Any;
}

/** x, y, z and w of a turn, with w not below nothing. */
export const turnOf = (q: Any): number[] => [q.x, q.y, q.z, q.w].map((n) => (q.w < 0 ? -n : n) + 0);
export const placeOf = (v: Any): number[] => [v.x, v.y, v.z];

// ─── Unity ─────────────────────────────────────────────────────────────────────

/** The C# of one class, as JavaScript. */
function fromCSharp(code: string): string {
  const names = (words: string) =>
    words
      .split(',')
      .filter((one) => one.trim())
      .map((one) => (/\bparams\b/.test(one) ? '...' : '') + /(\w+)\s*$/.exec(one)![1])
      .join(', ');
  const start = code.indexOf('MonoBehaviour');
  const body = code.slice(
    code.indexOf('{', start) + 1,
    code.lastIndexOf('}', code.lastIndexOf('}') - 1)
  );
  const type = String.raw`(?:[A-Z][\w.]*(?:<[\w<>\[\]]+>)?(?:\[\])?|(?:int|float|bool|string|object)(?:\[\])?)`;
  let inside = false;
  return body
    .split('\n')
    .map((line) => {
      let text = line.replace(/\/\/.*$/, '');
      if (/^ {8}private class (\w+)/.test(text)) inside = true;
      else if (/^ {8}\}/.test(text)) {
        inside = false;
      }
      text = text
        .replace(/(\d(?:\.\d+)?(?:e-?\d+)?)f\b/g, '$1')
        .replace(/private class/, 'class')
        .replace(/\(int\)/g, '')
        .replace(/new float\[\] \{([^}]*)\}/g, '[$1]')
        .replace(/new float\[size\]/, 'new Array(size).fill(0)')
        .replace(new RegExp(String.raw`new System\.Collections\.Generic\.List<\w+>\(\)`), '[]')
        .replace(/new HoloClip \{(.*)\}/, (_, set: string) => {
          return `Object.assign(new HoloClip(), {${set.replace(/ = /g, ': ')}})`;
        })
        .replace(/\.Length\b/g, '.length')
        .replace(/holoClips\.Add\(/, 'holoClips.push(')
        .replace(/foreach \(var (\w+) in ([\w.]+)\)/g, 'for (const $1 of $2)')
        .replace(/<(\w+)>\(/g, '("$1", ')
        .replace(/(new Color\([^)]*\)) \* ([\w.[\]]+)/g, '$1.times($2)')
        .replace(/((?:Quaternion\.Euler\([^)]*\)(?: \* )?){2,})/, (all) => {
          return `turned(${all.split(' * ').join(', ')})`;
        });
      const member = new RegExp(
        String.raw`^(\s*)(?:public |private |readonly |static )+(?:${type}|void) (\w+)(\(.*\))?(.*)$`
      ).exec(text);
      const maker = /^(\s*)public (\w+)\((.*)\)$/.exec(text);
      if (maker) return `${maker[1]}constructor(${names(maker[3])})`;
      if (member) {
        const [, space, name, words, rest] = member;
        if (words)
          return `${space}${inside ? '' : 'function '}${name}(${names(words.slice(1, -1))})${rest}`;
        return `${space}${inside ? '' : 'let '}${name}${rest}`;
      }
      return text.replace(new RegExp(String.raw`^(\s*|\s*for \()(?:int|float|var) `), '$1let ');
    })
    .join('\n');
}

export function playUnity(code: string): Played {
  class Vector3 {
    constructor(
      public x = 0,
      public y = 0,
      public z = 0
    ) {}
  }
  class Color {
    constructor(
      public r = 1,
      public g = 1,
      public b = 1,
      public a = 1
    ) {}
    times(n: number) {
      return new Color(this.r * n, this.g * n, this.b * n, this.a * n);
    }
  }
  class Quaternion {
    constructor(
      public x = 0,
      public y = 0,
      public z = 0,
      public w = 1
    ) {}
    static Euler(x: number, y: number, z: number) {
      // Unity's own order: about z, then x, then y.
      const half = (n: number) => (n * Math.PI) / 360;
      const about = (n: number, axis: 'x' | 'y' | 'z') =>
        Object.assign(new Quaternion(0, 0, 0, Math.cos(half(n))), { [axis]: Math.sin(half(n)) });
      return turned(about(y, 'y'), about(x, 'x'), about(z, 'z'));
    }
    get normalized() {
      const long = Math.hypot(this.x, this.y, this.z, this.w);
      return new Quaternion(this.x / long, this.y / long, this.z / long, this.w / long);
    }
  }
  const turned = (...all: Quaternion[]): Quaternion =>
    all.reduce(
      (a, b) =>
        new Quaternion(
          a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
          a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
          a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
          a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
        )
    );
  const things: Any[] = [];
  class GameObject {
    active = true;
    parts: Record<string, Any> = {};
    transform: Any;
    constructor(public name = '') {
      things.push(this);
      const place = {
        localPosition: new Vector3(),
        localRotation: new Quaternion(),
        localScale: new Vector3(1, 1, 1),
        up: undefined,
        SetParent(up: Any) {
          this.up = up;
        },
        set localEulerAngles({ x, y, z }: Vector3) {
          this.localRotation = Quaternion.Euler(x, y, z);
        },
      };
      this.transform = loose(place);
    }
    static CreatePrimitive() {
      return new GameObject();
    }
    SetActive(on: boolean) {
      this.active = on;
    }
    AddComponent(kind: string) {
      return (this.parts[kind] = loose({}));
    }
    GetComponent(kind: string) {
      if (kind !== 'Renderer') return loose({});
      const words = new Set<string>();
      const set: Record<string, Any> = {};
      this.parts.Renderer ??= {
        material: loose({
          words,
          set,
          _color: new Color(),
          // A colour is a value there, so what one reads is a copy.
          get color() {
            return Object.assign(new Color(), this._color);
          },
          set color(value: Color) {
            this._color = value;
          },
          EnableKeyword: (word: string) => words.add(word),
          SetColor: (word: string, value: Any) => (set[word] = value),
          SetFloat: (word: string, value: Any) => (set[word] = value),
          SetInt: (word: string, value: Any) => (set[word] = value),
        }),
      };
      return this.parts.Renderer;
    }
  }
  const Time = { deltaTime: 0 };
  const known = {
    Vector3,
    Color,
    Quaternion,
    GameObject,
    Time,
    turned,
    transform: loose({ root: true }),
    Mathf: { Min: Math.min, Max: Math.max, Lerp: lerp },
    PrimitiveType: loose({}),
    LightType: loose({}),
    RenderSettings: loose({}),
    Debug: { LogWarning: () => undefined },
    Resources: { Load: () => null },
    Instantiate: () => new GameObject(),
    Material: loose({}),
    UnityEngine: {
      Rendering: {
        BlendMode: { SrcAlpha: 5, OneMinusSrcAlpha: 10 },
        RenderQueue: { Transparent: 3000 },
      },
    },
  };
  const script = `${fromCSharp(code)}
return { Awake, Update: typeof Update === 'undefined' ? () => {} : Update, start: typeof PlayAnimation === 'undefined' ? undefined : PlayAnimation };`;
  const scene = new Function(...Object.keys(known), script)(...Object.values(known));
  scene.Awake();
  return {
    wait(seconds) {
      const frames = Math.max(1, Math.round(seconds * 100));
      Time.deltaTime = seconds / frames;
      for (let i = 0; i < frames; i++) scene.Update();
    },
    start: (clip) => scene.start(clip),
    thing: (name) => things.find((one) => one.name === name),
  };
}

// ─── Godot ─────────────────────────────────────────────────────────────────────

/** GDScript as JavaScript: a block is what is further in. */
function fromGDScript(code: string): string {
  const out: string[] = [];
  const open: number[] = [];
  let brackets = 0;
  for (const line of code.split('\n')) {
    let text = line.trim().replace(/^#.*$/, '');
    if (!text || /^(?:extends|class_name)\b/.test(text)) continue;
    const deep = /^\t*/.exec(line)![0].length;
    if (!brackets) while (open.length && open[open.length - 1] >= deep) out.push('}') && open.pop();
    // What is in quotes is left alone.
    const said: string[] = [];
    text = text.replace(/"(?:[^"\\]|\\.)*"/g, (all) => `§${said.push(all) - 1}§`);
    const before = brackets;
    brackets += (text.match(/[([{]/g)?.length ?? 0) - (text.match(/[)\]}]/g)?.length ?? 0);
    const words = (args: string) => args.replace(/: *\w+/g, '');
    text = text
      .replace(/\bnot /g, '!')
      .replace(/ and /g, ' && ')
      .replace(/ or /g, ' || ')
      .replace(/\bnull\b/g, 'null')
      .replace(/^(var )/, 'let ')
      .replace(/^(.*?= )(.+) if (.+) else (.+)$/, '$1$3 ? $2 : $4');
    let block = false;
    if (!before) {
      text = text
        .replace(/^func (\w+)\((.*?)\).*:$/, (_, name, args) => `function ${name}(${words(args)})`)
        .replace(/^if (.+?): (.+)$/, 'if ($1) $2')
        .replace(/^if (.+):$/, 'if ($1)')
        .replace(/^for (\w+) in (.+):$/, 'for (const $1 of each($2))');
      block = /:$/.test(line.trim());
    }
    text = text.replace(/§(\d+)§/g, (_, i) => said[Number(i)]);
    if (block) open.push(deep);
    out.push(text + (block ? ' {' : brackets ? '' : ';'));
  }
  return [...out, ...open.map(() => '}')].join('\n');
}

export function playGodot(code: string): Played {
  const vector = (x: number, y: number, z: number) => ({ x, y, z });
  const quaternion = (x: number, y: number, z: number, w: number) => ({ x, y, z, w });
  const color = (r = 1, g = 1, b = 1, a = 1) => ({ r, g, b, a });
  const names = new Set<Any>();
  const players: Any[] = [];
  const node = (kind: string) => ({
    new: () => {
      const one: Any = loose({
        kind,
        name: '',
        visible: true,
        position: vector(0, 0, 0),
        rotation_degrees: vector(0, 0, 0),
        scale: vector(1, 1, 1),
        quaternion: undefined,
        up: undefined as Any,
        inside: [] as Any[],
        add_child(child: Any) {
          // Godot refuses a node that is somewhere already.
          if (child.up) throw new Error(`${child.name} already has a parent`);
          child.up = this;
          this.inside.push(child);
        },
      });
      names.add(one);
      return one;
    },
  });
  const TYPES = { TYPE_VALUE: 0, TYPE_POSITION_3D: 1, TYPE_ROTATION_3D: 2, TYPE_SCALE_3D: 3 };
  const Animation = {
    ...TYPES,
    LOOP_NONE: 0,
    LOOP_LINEAR: 1,
    new: () => {
      const tracks: Any[] = [];
      return {
        length: 0,
        loop_mode: 0,
        tracks,
        add_track: (type: number) => tracks.push({ type, on: true, keys: [] }) - 1,
        track_set_path: (i: number, path: string) => (tracks[i].path = path),
        track_get_path: (i: number) => tracks[i].path,
        track_get_type: (i: number) => tracks[i].type,
        track_set_enabled: (i: number, on: boolean) => (tracks[i].on = on),
        track_set_interpolation_loop_wrap: () => undefined,
        track_insert_key: (i: number, at: number, value: Any) => tracks[i].keys.push([at, value]),
        get_track_count: () => tracks.length,
      };
    },
  };
  const between = (a: Any, b: Any, t: number): Any =>
    typeof a === 'number'
      ? lerp(a, b, t)
      : Object.fromEntries(Object.keys(a).map((key) => [key, lerp(a[key], b[key], t)]));
  const AnimationPlayer = {
    new: () => {
      const one: Any = Object.assign(node('AnimationPlayer').new(), {
        time: 0,
        playing: undefined as Any,
        clips: {} as Any,
        add_animation_library(_: string, library: Any) {
          this.clips = library.clips;
        },
        stop() {
          this.playing = undefined;
          this.time = 0;
        },
        play(name: string) {
          this.playing = this.clips[name];
        },
        advance(seconds: number) {
          const clip = this.playing;
          if (!clip) return;
          this.time += seconds;
          if (this.time >= clip.length) {
            if (clip.loop_mode) this.time %= clip.length;
            else [this.time, this.playing] = [clip.length, undefined];
          }
          for (const { type, on, keys, path } of clip.tracks) {
            if (!on) continue;
            const next = Math.max(
              0,
              keys.findIndex(([at]: [number]) => at >= this.time)
            );
            const [[at, a], [end, b]] = [keys[Math.max(0, next - 1)], keys[next]];
            const now = between(a, b, end > at ? (this.time - at) / (end - at) : 0);
            const [where, ...steps] = path.split(':');
            if (where !== '.') throw new Error(`nothing at ${where}`);
            if (type) steps.push(['', 'position', 'quaternion', 'scale'][type]);
            const last = steps.pop();
            const of = steps.reduce((thing: Any, step: string) => thing[step], one.up);
            if (!(last in of)) throw new Error(`no ${path}`);
            of[last] = now;
          }
        },
      });
      players.push(one);
      return one;
    },
  };
  const kinds = [...new Set(code.match(/\b[A-Z]\w+(?=\.new\(\))/g))].filter(
    (kind) => !kind.startsWith('Animation')
  );
  const mesh = (kind: string) => ({ new: () => loose({ kind }) });
  const paint = {
    new: () =>
      loose({ albedo_color: color(), emission: color(0, 0, 0), emission_energy_multiplier: 1 }),
  };
  const known: Record<string, Any> = {
    ...Object.fromEntries(
      kinds.map((kind) => [
        kind,
        /3D$/.test(kind) && !/Material/.test(kind) ? node(kind) : mesh(kind),
      ])
    ),
    StandardMaterial3D: paint,
    BaseMaterial3D: { TRANSPARENCY_ALPHA: 1 },
    Animation,
    AnimationPlayer,
    AnimationLibrary: {
      new: () => {
        const clips: Any = {};
        return { clips, add_animation: (name: string, clip: Any) => (clips[name] = clip) };
      },
    },
    Vector3: vector,
    Vector2: (x: number, y: number) => ({ x, y }),
    Quaternion: quaternion,
    Color: Object.assign(color, {
      html: (hex: string) =>
        color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)),
      WHITE: color(),
    }),
    NodePath: (path: string) => path,
    ResourceLoader: { exists: () => false },
    PlaneMesh: { ...mesh('PlaneMesh'), FACE_Z: 2 },
    EULER_ORDER_XYZ: 0,
    push_warning: () => undefined,
    load: () => ({ instantiate: () => node('Node3D').new() }),
    is_instance_valid: (one: Any) => !!one,
    str: String,
    each: (of: Any) => (typeof of === 'number' ? Array.from({ length: of }, (_, i) => i) : of),
    self: node('scene').new(),
  };
  const script = `${fromGDScript(code)}
return { _ready, start: typeof play_animation === 'undefined' ? undefined : play_animation };`
    .replace(/\.trim_suffix\(":a"\)/g, '.replace(/:a$/, "")')
    .replace(/\.append\(/g, '.push(')
    .replace(/\.back\(\)/g, '.at(-1)')
    .replace(/(track\[2\])\.size\(\)/g, '$1.length');
  const scene = new Function(...Object.keys(known), script)(...Object.values(known));
  scene._ready();
  const inScene = (one: Any): boolean => one === known.self || (!!one.up && inScene(one.up));
  return {
    wait(seconds) {
      const frames = Math.max(1, Math.round(seconds * 100));
      for (let i = 0; i < frames; i++) for (const one of players) one.advance(seconds / frames);
    },
    start: (clip) => scene.start(clip),
    thing: (name) =>
      [...names].find(
        (one) => one.name === name && /^(?!Anim|Rigid)/.test(one.kind) && inScene(one)
      ),
  };
}
