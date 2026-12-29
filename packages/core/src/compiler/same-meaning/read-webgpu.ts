/** The facts of what WebGPUCompiler wrote, worked out from its text alone. */
import { type Placement, type Reading, stretched, UnreadableOutput, type Vec3 } from './facts';

/** What the vertex helpers in the output make, as [shape, its width, height and depth]. */
const SHAPE_OF: Record<string, (...sizes: number[]) => [string, Vec3]> = {
  generateCubeVertices: (side) => ['box', [side, side, side]],
  generateSphereVertices: (r) => ['sphere', [2 * r, 2 * r, 2 * r]],
  generateCylinderVertices: (r, high) => ['cylinder', [2 * r, high, 2 * r]],
  generateCapsuleVertices: (r, high) => ['capsule', [2 * r, high, 2 * r]],
  generateConeVertices: (r, high) => ['cone', [2 * r, high, 2 * r]],
  generateStandingPlaneVertices: (wide, high) => ['plane', [wide, high, 0]],
  generatePlaneVertices: (wide, deep) => ['plane', [wide, 0, deep]],
  generateTorusVertices: (r, tube) => ['torus', [2 * (r + tube), 2 * tube, 2 * (r + tube)]],
};

/** The shader lines that make a model matrix and a material what this reader takes them for. */
const RELIES_ON = [
  '@group(0) @binding(0) var<uniform> u: Uniforms;',
  'let w = u.model * vec4<f32>(i.pos, 1.0);',
  'o.clip = cam.viewProj * w;',
  'struct Mat { color: vec4<f32>, rm: vec4<f32>, emissive: vec4<f32> };',
  '@group(0) @binding(1) var<uniform> mat: Mat;',
  'let lit = mat.color.rgb * (0.15 + acc);',
];

const NUMBERS = String.raw`new Float32Array\(\[([^\]]*)\]\), GPUBufferUsage\.UNIFORM`;
const DRAW =
  /^rp\.setPipeline\((\w+)Pipeline\); rp\.setBindGroup\(0, \1Bind\); rp\.setVertexBuffer\(0, \1VBO\); rp\.draw\(\1VertexCount\);$/;

export function readWebGPU(output: string): Reading {
  for (const line of RELIES_ON) {
    if (!output.includes(line)) throw new UnreadableOutput(`the shader has no longer "${line}"`);
  }
  const lines = output.split('\n').map((line) => line.trim());

  /** The one line that fits; none or two is something this reader does not know. */
  const only = (form: RegExp, what: string): string[] => {
    const found = lines.map((line) => form.exec(line)).filter((match) => match !== null);
    if (found.length !== 1) throw new UnreadableOutput(`${found.length} lines give ${what}`);
    return [...found[0]];
  };
  const numbers = (text: string, count: number, what: string): number[] => {
    const read = text.split(',').map((n) => (n.trim() ? Number(n) : NaN));
    if (read.length !== count || !read.every(Number.isFinite)) {
      throw new UnreadableOutput(`${what} is not ${count} numbers`);
    }
    return read;
  };

  const reading: Reading = new Map();
  for (const line of lines) {
    if (!line.includes('rp.draw')) continue;
    const v = DRAW.exec(line)?.[1];
    if (!v) throw new UnreadableOutput(`something else is drawn: ${line}`);

    const name = JSON.parse(
      only(
        RegExp(
          String.raw`^holoGraphObjects\.push\(\{ id: ("(?:[^"\\]|\\.)*").* modelBuffer: ${v}Model, matBuffer: ${v}Mat, visible: true \}\);$`
        ),
        `the name of ${v}`
      )[1]
    );
    const [, make, sizes] = only(
      RegExp(String.raw`^const ${v}Vertices = (\w+)\(([^()]*)\);$`),
      `the shape of ${v}`
    );
    if (!SHAPE_OF[make]) throw new UnreadableOutput(`${v} is made by ${make}`);
    const [shape, wide] = SHAPE_OF[make](...sizes.split(',').map(Number));
    only(
      RegExp(
        String.raw`^const ${v}VBO = createBuffer\(device, ${v}Vertices, GPUBufferUsage\.VERTEX\);$`
      ),
      `the points of ${v}`
    );
    only(
      RegExp(
        String.raw`^\{ binding: 0, resource: \{ buffer: ${v}Model \} \}, \{ binding: 1, resource: \{ buffer: ${v}Mat \} \},`
      ),
      `what ${v} is drawn with`
    );
    const m = numbers(
      only(
        RegExp(String.raw`^const ${v}Model = createBuffer\(device, ${NUMBERS}\);$`),
        `the place of ${v}`
      )[1],
      16,
      `the place of ${v}`
    );
    const mat = numbers(
      only(
        RegExp(String.raw`^const ${v}Mat = createBuffer\(device, ${NUMBERS}\);$`),
        `the look of ${v}`
      )[1],
      12,
      `the look of ${v}`
    );
    if (lines.some((at) => RegExp(String.raw`writeBuffer\(${v}(Model|Mat)\b`).test(at))) {
      throw new UnreadableOutput(`${v} is changed after it is made`);
    }

    // Column by column: the three axes, then the middle.
    const placed: Placement = {
      axes: [m.slice(0, 3), m.slice(4, 7), m.slice(8, 11)] as Placement['axes'],
      middle: m.slice(12, 15) as Vec3,
    };
    if (reading.has(name)) throw new UnreadableOutput(`"${name}" is drawn twice`);
    reading.set(name, {
      shape,
      placed: stretched(placed, wide),
      colour: mat.slice(0, 3) as Vec3,
      roughness: mat[4],
      metalness: mat[5],
    });
  }
  return reading;
}
