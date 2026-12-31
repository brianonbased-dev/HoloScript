/**
 * The facts of what GodotCompiler wrote, worked out from its text alone.
 *
 * Every line has to be one this reader knows. It follows them as Godot 4 does, and what a line
 * leaves out is what Godot's own documentation gives as the default.
 */
import {
  NOT_MOVED,
  type Placement,
  type Reading,
  stretched,
  UnreadableOutput,
  type Vec3,
  within,
} from './facts';

/** What each mesh is when only made, as [shape, its width, height and depth]. */
const MESHES: Record<string, [string, Vec3]> = {
  BoxMesh: ['box', [1, 1, 1]],
  SphereMesh: ['sphere', [1, 1, 1]],
  CylinderMesh: ['cylinder', [1, 2, 1]],
  PlaneMesh: ['plane', [2, 0, 2]],
  TorusMesh: ['torus', [2, 0.5, 2]],
  CapsuleMesh: ['capsule', [1, 2, 1]],
};

interface Material {
  colour: Vec3;
  roughness: number;
  metalness: number;
}
/** StandardMaterial3D when only made. A mesh with no material at all looks the same. */
const BARE: Material = { colour: [1, 1, 1], roughness: 1, metalness: 0 };

interface Node {
  mesh?: [string, Vec3];
  name?: string;
  position: Vec3;
  degrees: Vec3;
  /** Whether it turns about Y before X. */
  yFirst?: boolean;
  scale: Vec3;
  look: Material;
  children: string[];
  /** It shows nothing, and only holds the parts of a thing. */
  holder?: boolean;
}

/** Godot turns about Z first, then X, then Y. Told so, it turns about Z, then Y, then X. */
function turned([x, y, z]: Vec3, yFirst: boolean): Placement['axes'] {
  const [a, b, c] = [x, y, z].map((degrees) => (degrees * Math.PI) / 180);
  const about = (axes: Placement['axes']): Placement => ({ axes, middle: [0, 0, 0] });
  const [sa, ca, sb, cb, sc, cc] = [a, b, c].flatMap((angle) => [Math.sin(angle), Math.cos(angle)]);
  const aboutX = about([
    [1, 0, 0],
    [0, ca, sa],
    [0, -sa, ca],
  ]);
  const aboutY = about([
    [cb, 0, -sb],
    [0, 1, 0],
    [sb, 0, cb],
  ]);
  const aboutZ = about([
    [cc, sc, 0],
    [-sc, cc, 0],
    [0, 0, 1],
  ]);
  const last = yFirst ? within(aboutX, aboutY) : within(aboutY, aboutX);
  return within(last, aboutZ).axes;
}

const NUMBER = String.raw`(-?[\d.]+(?:e[+-]?\d+)?)`;
const THREE = String.raw`Vector3\(${NUMBER}, ${NUMBER}, ${NUMBER}\)`;

export function readGodot(output: string): Reading {
  const nodes = new Map<string, Node>();
  const materials = new Map<string, Material>();
  const roots: string[] = [];
  const placedNodes = new Set<string>();

  const get = <T>(from: Map<string, T>, name: string): T => {
    const found = from.get(name);
    if (!found) throw new UnreadableOutput(`"${name}" is used before it is made`);
    return found;
  };
  const make = <T>(into: Map<string, T>, name: string, made: T) => {
    if (nodes.has(name) || materials.has(name)) {
      throw new UnreadableOutput(`"${name}" is made twice`);
    }
    into.set(name, made);
  };
  const three = (parts: string[]) => parts.map(Number) as Vec3;

  const LINES: Array<[RegExp, (...parts: string[]) => void]> = [
    [/^(#.*|extends Node3D|class_name \w+|func _ready\(\):|pass)?$/, () => {}],
    [
      /^var (\w+) = MeshInstance3D\.new\(\)$/,
      (v) =>
        make(nodes, v, {
          position: [0, 0, 0],
          degrees: [0, 0, 0],
          scale: [1, 1, 1],
          look: BARE,
          children: [],
        }),
    ],
    [
      /^var (\w+) = Node3D\.new\(\)$/,
      (v) =>
        make(nodes, v, {
          position: [0, 0, 0],
          degrees: [0, 0, 0],
          scale: [1, 1, 1],
          look: BARE,
          children: [],
          holder: true,
        }),
    ],
    [
      RegExp(
        String.raw`^(\w+)\.scale = Vector3\(1\.0 / ${NUMBER}, 1\.0 / ${NUMBER}, 1\.0 / ${NUMBER}\)$`
      ),
      (v, ...parts) => {
        get(nodes, v).scale = three(parts).map((n) => 1 / n) as Vec3;
      },
    ],
    [
      /^(\w+)\.mesh = (\w+)\.new\(\)$/,
      (v, mesh) => {
        if (!MESHES[mesh]) throw new UnreadableOutput(`the mesh ${mesh} is not known`);
        const [shape, size] = MESHES[mesh];
        get(nodes, v).mesh = [shape, [...size]];
      },
    ],
    [
      RegExp(String.raw`^(\w+)\.mesh\.size = ${THREE}$`),
      (v, ...size) => {
        const node = get(nodes, v);
        if (node.mesh?.[0] !== 'box') throw new UnreadableOutput(`${v} is given a box's size`);
        node.mesh = ['box', three(size)];
      },
    ],
    [
      RegExp(String.raw`^(\w+)\.mesh\.size = Vector2\(${NUMBER}, ${NUMBER}\)$`),
      (v, wide, deep) => {
        const node = get(nodes, v);
        if (node.mesh?.[0] !== 'plane') throw new UnreadableOutput(`${v} is given a plane's size`);
        node.mesh = ['plane', [Number(wide), 0, Number(deep)]];
      },
    ],
    [
      RegExp(
        String.raw`^(\w+)\.mesh\.(height|radius|top_radius|inner_radius|outer_radius) = ${NUMBER}$`
      ),
      (v, what, number) => {
        const { mesh } = get(nodes, v);
        const n = Number(number);
        if (what === 'height' && ['cylinder', 'cone', 'capsule'].includes(mesh?.[0] ?? '')) {
          mesh![1][1] = n;
        } else if (what === 'radius' && mesh?.[0] === 'capsule') {
          mesh[1][0] = mesh[1][2] = 2 * n;
        } else if (what === 'top_radius' && mesh?.[0] === 'cylinder' && n === 0) {
          mesh[0] = 'cone';
        } else if (what === 'inner_radius' && mesh?.[0] === 'torus') {
          mesh[1][1] = mesh[1][0] / 2 - n;
        } else if (what === 'outer_radius' && mesh?.[0] === 'torus') {
          const inner = mesh[1][0] / 2 - mesh[1][1];
          mesh[1] = [2 * n, n - inner, 2 * n];
        } else {
          throw new UnreadableOutput(`${v} is given a ${what} of ${number}`);
        }
      },
    ],
    [/^var (\w+) = StandardMaterial3D\.new\(\)$/, (v) => make(materials, v, { ...BARE })],
    [
      /^(\w+)\.albedo_color = Color\.html\("#([0-9a-fA-F]{6})"\)$/,
      (v, hex) => {
        get(materials, v).colour = [0, 2, 4].map(
          (at) => parseInt(hex.slice(at, at + 2), 16) / 255
        ) as Vec3;
      },
    ],
    [
      RegExp(String.raw`^(\w+)\.(roughness|metallic) = ${NUMBER}$`),
      (v, what, share) => {
        get(materials, v)[what === 'metallic' ? 'metalness' : 'roughness'] = Number(share);
      },
    ],
    [
      /^(\w+)\.material_override = (\w+)$/,
      (v, material) => {
        get(nodes, v).look = get(materials, material);
      },
    ],
    [
      /^(\w+)\.name = ("(?:[^"\\]|\\.)*")$/,
      (v, name) => {
        get(nodes, v).name = JSON.parse(name);
      },
    ],
    [
      RegExp(String.raw`^(\w+)\.(position|rotation_degrees|scale) = ${THREE}$`),
      (v, what, ...parts) => {
        const key = what === 'rotation_degrees' ? 'degrees' : (what as 'position' | 'scale');
        get(nodes, v)[key] = three(parts);
      },
    ],
    [
      /^(\w+)\.rotation_order = EULER_ORDER_XYZ$/,
      (v) => {
        get(nodes, v).yFirst = true;
      },
    ],
    [
      /^(\w+)\.mesh\.orientation = PlaneMesh\.FACE_Z$/,
      (v) => {
        const { mesh } = get(nodes, v);
        if (mesh?.[0] !== 'plane') throw new UnreadableOutput(`${v} is stood up as a plane is`);
        mesh[1] = [mesh[1][0], mesh[1][2], 0];
      },
    ],
    [
      /^(\w+)\.add_child\((\w+)\)$/,
      (into, v) => {
        get(nodes, v);
        if (placedNodes.has(v)) throw new UnreadableOutput(`${v} is put in twice`);
        placedNodes.add(v);
        (into === 'self' ? roots : get(nodes, into).children).push(v);
      },
    ],
  ];

  for (const line of output.split('\n').map((text) => text.trim())) {
    const known = LINES.map(([form, act]) => ({ parts: form.exec(line), act })).find(
      ({ parts }) => parts
    );
    if (!known) throw new UnreadableOutput(`a line is not known: ${line}`);
    known.act(...known.parts!.slice(1));
  }

  const reading: Reading = new Map();
  const visit = (outer: Placement) => (v: string) => {
    const node = get(nodes, v);
    const { mesh, name, position, degrees, yFirst = false, scale, look, children } = node;
    const own = within(
      outer,
      stretched({ axes: turned(degrees, yFirst), middle: position }, scale)
    );
    if (node.holder && !mesh) return void children.forEach(visit(own));
    if (!mesh || name === undefined) throw new UnreadableOutput(`${v} has no mesh or no name`);
    if (reading.has(name)) throw new UnreadableOutput(`"${name}" is shown twice`);
    reading.set(name, { shape: mesh[0], placed: stretched(own, mesh[1]), ...look });
    children.forEach(visit(own));
  };
  roots.forEach(visit(NOT_MOVED));
  return reading;
}
