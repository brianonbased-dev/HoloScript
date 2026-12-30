/** One still scene, two targets: the same, different, or not to be said. */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GodotCompiler } from '../../GodotCompiler';
import { WebGPUCompiler } from '../../WebGPUCompiler';
import { checkSameMeaning, type MeaningCompilers, type MeaningTarget } from '../index';
import { readGodot } from '../read-godot';
import { readWebGPU } from '../read-webgpu';

const SCENE = `composition "Table" {
  object "Red Box" { mesh: "cube"  position: [1, 2, 3]  scale: [2, 1, 0.5]
    material: { color: "#ff3366"  roughness: 0.3  metalness: 0.7 } }
  object "Ball" { mesh: "sphere"  position: [-1.5, 0, 0]  scale: 2 }
}`;
const one = (words: string) => `composition "S" { object "A" { ${words} } }`;

const REAL: MeaningCompilers = {
  webgpu: (scene) => new WebGPUCompiler().compile(scene, ''),
  godot: (scene) => new GodotCompiler().compile(scene, ''),
};
/** The real compilers, one of them with something else in its output. */
const spoiled = (target: MeaningTarget, from: string | RegExp, to: string): MeaningCompilers => {
  let spoiledOnce = false;
  return {
    ...REAL,
    [target]: (scene) => {
      const output = REAL[target](scene);
      const wrong = output.replace(from, to);
      // Later outputs are of a scene changed a little, which may not have that text.
      if (wrong === output && !spoiledOnce) throw new Error(`nothing to spoil: ${from}`);
      spoiledOnce = true;
      return wrong;
    },
  };
};
const facts = (source: string, compilers?: MeaningCompilers) => {
  const { verdict, differences } = checkSameMeaning(source, compilers);
  return [verdict, ...differences.map(({ thing, fact }) => `${fact} of ${thing}`)];
};

describe('a scene both targets show alike', () => {
  it('is the same, and says which looks were left open', () => {
    expect(checkSameMeaning(SCENE)).toEqual({
      verdict: 'same',
      reasons: [],
      differences: [],
      notRead: [],
      open: ['colour', 'roughness', 'metalness'].map((look) => ({ thing: 'Ball', look })),
      says: ['WebGPU and Godot show all 2 things alike.'],
    });
  });

  it.each([
    'mesh: "box"',
    'mesh: "sphere" position: [-0.001, 1000, 0.0000001] scale: 0.01',
    'mesh: "cube" size: [1, 2, 3]',
    'mesh: "plane" size: 4',
    'mesh: "cube" material: { color: "#010203" }',
    'mesh: "cube" material: { roughness: 0 metalness: 1 }',
    'geometry: "sphere"',
    'mesh: "cylinder" scale: [1, 2, 3]',
    'mesh: "cone"',
    'mesh: "plane"',
    'mesh: "plane" scale: [4, 1, 6] rotation: [0, 0, 90]',
    'mesh: "torus" scale: 2',
    'mesh: "capsule"',
    'mesh: "capsule" scale: [0.36, 0.88, 0.36] rotation: [30, 0, 0]',
    'mesh: "capsule" scale: [2, 1, 2]',
    'mesh: "capsule" scale: [1, 2, 1] object "B" { mesh: "cube" position: [0, 1, 0] }',
    'mesh: "cube" material: { metallic: 0.5 }',
    'mesh: "cube" material: { baseColor: "#336699" }',
    'geometry: "plane" size: 4',
    'mesh: "cube" color: "#ff0000"',
    'mesh: "cube" rotation: [0, 90, 0]',
    'mesh: "cube" rotation: [20, -30, 140] scale: [1, 2, 3] position: [4, 5, 6]',
    'mesh: "cube" position: [1, 0, 0] object "B" { mesh: "sphere" position: [0, 1, 0] }',
    'mesh: "cube" size: [2, 3, 4] object "B" { mesh: "sphere" position: [0, 1, 0] }',
    `mesh: "cube" position: [1, 2, 3] rotation: [10, 20, 30] scale: [1, 2, 0.5]
      object "B" { mesh: "sphere" position: [0, 1, 0] rotation: [-40, 5, 60] scale: 3
        object "C" { mesh: "cube" position: [7, 0, 0] rotation: [0, 0, 90] } }`,
    `mesh: "cube" position: [1, 2, 3] rotation: [10, 20, 30] scale: [1, 2, 0.5] scale_parts: true
      object "B" { mesh: "sphere" position: [0, 1, 0] rotation: [-40, 5, 60] scale: 3 scale_parts: true
        object "C" { mesh: "cube" position: [7, 0, 0] rotation: [0, 0, 90] } }`,
  ])('%s', (words) => {
    expect(checkSameMeaning(one(words))).toMatchObject({ verdict: 'same', notRead: [] });
  });
});

it.each([
  ['geometry: "sphere" mesh: "cube"', 'mesh'],
  ['mesh: "cube" color: "#ff0000" material: { color: "#00ff00" }', 'material.color'],
])('of two words for one thing both follow the same one: %s', (words, word) => {
  expect(checkSameMeaning(one(words))).toMatchObject({
    differences: [],
    notRead: [
      { thing: 'A', word, target: 'webgpu' },
      { thing: 'A', word, target: 'godot' },
    ],
  });
});

describe('one target is made to say something else', () => {
  it.each<[MeaningTarget, string | RegExp, string, string]>([
    ['webgpu', /rp\.setPipeline\(BallPipeline\).*/, '', 'there of Ball'],
    [
      'webgpu',
      'const BallVertices = generateSphereVertices(0.5',
      'const BallVertices = generateSphereVertices(0.6',
      'size of Ball',
    ],
    ['webgpu', 'generateSphereVertices(0.5, 16, 16)', 'generateCubeVertices(1.0)', 'shape of Ball'],
    ['webgpu', '0,0,0.5,0, 1,2,3,1', '0,0,0.5,0, 1,2,-3,1', 'place of Red Box'],
    ['webgpu', '[2,0,0,0, 0,1,0,0, 0,0,0.5,0', '[2,0,0,0, 0,1,0,0, 0,0,0.6,0', 'size of Red Box'],
    ['webgpu', '[2,0,0,0, 0,1,0,0, 0,0,0.5,0', '[0,0,-2,0, 0,1,0,0, 0.5,0,0,0', 'turn of Red Box'],
    ['webgpu', /(const Red_BoxMat = .*?)0\.2,/, '$10.21,', 'colour of Red Box'],
    ['webgpu', '1.0, 0.3,0.7,1,0', '1.0, 0.31,0.7,1,0', 'roughness of Red Box'],
    ['webgpu', '1.0, 0.3,0.7,1,0', '1.0, 0.3,0.71,1,0', 'metalness of Red Box'],
    ['godot', 'self.add_child(Ball)', '', 'there of Ball'],
    ['godot', 'Ball.mesh = SphereMesh.new()', 'Ball.mesh = BoxMesh.new()', 'shape of Ball'],
    [
      'godot',
      'Ball.position = Vector3(-1.5, 0, 0)',
      'Ball.position = Vector3(-1.5, 0, 0.01)',
      'place of Ball',
    ],
    [
      'godot',
      'Red_Box.scale = Vector3(2, 1, 0.5)',
      'Red_Box.scale = Vector3(2, 1, 0.51)',
      'size of Red Box',
    ],
    [
      'godot',
      'Red_Box.scale',
      'Red_Box.rotation_degrees = Vector3(0, 0, 1)\nRed_Box.scale',
      'turn of Red Box',
    ],
    ['godot', '#ff3366', '#ff3466', 'colour of Red Box'],
    ['godot', 'roughness = 0.3', 'roughness = 0.31', 'roughness of Red Box'],
    ['godot', 'metallic = 0.7', 'metallic = 0.71', 'metalness of Red Box'],
  ])('%s: %s', (target, from, to, found) => {
    expect(facts(SCENE, spoiled(target, from, to))).toEqual(['different', found]);
  });

  it('a look that is made but never put on is not shown', () => {
    const report = facts(SCENE, spoiled('godot', 'Red_Box.material_override = Red_Box_mat', ''));
    expect(report).toEqual([
      'different',
      ...['colour', 'roughness', 'metalness'].map((look) => `${look} of Red Box`),
    ]);
  });

  it('a flat thing made thick differs in shape and size, and not in how it is turned', () => {
    const thick = spoiled('webgpu', /(const AVertices = ).*/, '$1generateCubeVertices(1.0);');
    expect(facts(one('mesh: "plane" size: 4'), thick)).toEqual([
      'different',
      'shape of A',
      'size of A',
    ]);
  });

  it('a thing one target makes up is found', () => {
    const more =
      'var X = MeshInstance3D.new()\nX.mesh = BoxMesh.new()\nX.name = "X"\nself.add_child(X)\n';
    expect(facts(SCENE, spoiled('godot', /$/, `\n${more}`))).toEqual(['different', 'there of X']);
  });

  it('a thing that neither shows is no agreement', () => {
    const none: MeaningCompilers = {
      webgpu: spoiled('webgpu', /rp\.setPipeline\(BallPipeline\).*/, '').webgpu,
      godot: spoiled('godot', 'self.add_child(Ball)', '').godot,
    };
    expect(facts(SCENE, none)).toEqual(['different', 'there of Ball']);
  });
});

describe('what a target wrote and the check does not know', () => {
  it.each<[MeaningTarget, string | RegExp, string, RegExp]>([
    ['webgpu', 'o.clip = cam.viewProj * w;', 'o.clip = cam.viewProj * w * 2.0;', /shader/],
    ['webgpu', 'let lit = mat.color.rgb', 'let lit = mat.color.bgr', /shader/],
    [
      'webgpu',
      'generateSphereVertices(0.5, 16, 16)',
      'generateBlobVertices(1)',
      /generateBlobVertices/,
    ],
    ['webgpu', 'const BallModel', 'const BallModal', /0 lines give the place of Ball/],
    ['webgpu', '0,0,2,0, -1.5,0,0,1]', '0,0,2,0, NaN,0,0,1]', /not 16 numbers/],
    ['webgpu', '0,0,2,0, -1.5,0,0,1]', '0,0,2,0, ,0,0,1]', /not 16 numbers/],
    ['webgpu', /$/, '\ndevice.queue.writeBuffer(BallModel, 0, x);', /changed after/],
    ['webgpu', /$/, '\nrp.draw(3);', /something else is drawn/],
    [
      'webgpu',
      '{ binding: 0, resource: { buffer: BallModel } }',
      '{ binding: 0, resource: { buffer: Red_BoxModel } }',
      /drawn with/,
    ],
    [
      'webgpu',
      'createBuffer(device, BallVertices',
      'createBuffer(device, Red_BoxVertices',
      /points of Ball/,
    ],
    ['webgpu', '{ id: "Ball"', '{ id: "Red Box"', /drawn twice/],
    ['godot', 'Ball.scale', 'Ball.visible = false\nBall.scale', /not known: Ball\.visible/],
    ['godot', 'SphereMesh', 'PrismMesh', /PrismMesh/],
    ['godot', 'Ball.position = Vector3(-1.5,', 'Ball.position = Vector3(nan,', /not known/],
    ['godot', 'self.add_child(Ball)', 'self.add_child(Ball)\nself.add_child(Ball)', /put in twice/],
    ['godot', 'var Ball =', 'var Red_Box =', /made twice/],
    ['godot', 'var Ball = MeshInstance3D.new()', '', /before it is made/],
    ['godot', 'Ball.scale', 'Ball.mesh.height = 1\nBall.scale', /given a height of 1/],
    ['godot', 'Ball.scale', 'Ball.mesh.top_radius = 0\nBall.scale', /given a top_radius/],
    ['godot', 'Ball.name = "Ball"', '', /no name/],
    ['godot', 'Ball.name = "Ball"', 'Ball.name = "Red Box"', /shown twice/],
    ['godot', 'Ball.scale', 'Ball.mesh.size = Vector3(1, 1, 1)\nBall.scale', /box's size/],
    ['godot', 'Ball.scale', 'Ball.mesh.size = Vector2(1, 1)\nBall.scale', /plane's size/],
  ])('%s: %s is no pass', (target, from, to, reason) => {
    const report = checkSameMeaning(SCENE, spoiled(target, from, to));
    expect([report.verdict, report.reasons.length]).toEqual(['unreadable', 1]);
    expect(report.reasons[0]).toMatch(reason);
  });

  it('a compiler that breaks is not taken for an answer', () => {
    const broken = {
      ...REAL,
      godot: () => {
        throw new Error('out of paper');
      },
    };
    expect(() => checkSameMeaning(SCENE, broken)).toThrow('out of paper');
  });
});

it.each([
  ['roughness', /A_mat\.roughness = .*/, 'WebGPU: 0.2. Godot: 1.'],
  ['metalness', /A_mat\.metallic = .*/, 'WebGPU: 0.7. Godot: 0.'],
  ['colour', /A_mat\.albedo_color = .*/, 'WebGPU: 0.2, 0.4, 0.8. Godot: 1, 1, 1.'],
])('a %s that Godot is not told is the one Godot starts with', (look, line, shows) => {
  const { says } = checkSameMeaning(
    one('mesh: "cube" material: { color: "#3366cc" roughness: 0.2 metalness: 0.7 }'),
    spoiled('godot', line, '')
  );
  expect(says).toContain(`The ${look} of "A" differs. ${shows}`);
});

describe('a size that is written', () => {
  it('is that of its own thing: the next one starts at what Godot makes', () => {
    const cylinder = one('mesh: "cylinder"');
    expect(checkSameMeaning(cylinder).verdict).toBe('same');
    const left = spoiled('godot', 'A.mesh.height = 1', '');
    expect(checkSameMeaning(cylinder, left).says).toContain(
      'The size of "A" differs. WebGPU: 1, 1, 1. Godot: 1, 2, 1.'
    );
  });

  it('is read from what the capsule is made with', () => {
    const wrong = spoiled(
      'webgpu',
      /= generateCapsuleVertices\(0\.5, 1\.0/,
      '= generateCapsuleVertices(1, 3'
    );
    expect(checkSameMeaning(one('mesh: "capsule"'), wrong).says).toContain(
      'The size of "A" differs. WebGPU: 2, 3, 2. Godot: 1, 1, 1.'
    );
  });
});

describe('the height of a plane', () => {
  /** Godot, with every scale of "A" that has the form written as the first one was. */
  const deaf = (form: RegExp): MeaningCompilers => ({
    ...REAL,
    godot: (scene) => REAL.godot(scene).replace(form, 'A.scale = Vector3(4, 1, 6)'),
  });
  const missed = [{ thing: 'A', word: 'scale', target: 'godot' }];

  it('is nothing, but its other two sides have to be followed', () => {
    const plane = one('mesh: "plane" scale: [4, 1, 6]');
    expect(checkSameMeaning(plane)).toMatchObject({ verdict: 'same', notRead: [] });
    for (const form of [/A\.scale = .*, 6\)/, /A\.scale = Vector3\(4, .*/]) {
      expect(checkSameMeaning(plane, deaf(form)).notRead).toEqual(missed);
    }
  });

  it('does not excuse a height the plane is put at', () => {
    const stuck: MeaningCompilers = {
      ...REAL,
      godot: (scene) => REAL.godot(scene).replace(/(A\.position = Vector3\([^,]+), [^,]+/, '$1, 1'),
    };
    const { notRead } = checkSameMeaning(one('mesh: "plane" position: [0, 1, 0]'), stuck);
    expect(notRead).toEqual([{ thing: 'A', word: 'position', target: 'godot' }]);
  });

  it('counts for what is inside it, when that has its size', () => {
    const holding = one(
      'mesh: "plane" scale: [4, 1, 6] scale_parts: true object "B" { mesh: "cube" position: [0, 1, 0] }'
    );
    expect(checkSameMeaning(holding)).toMatchObject({ verdict: 'same', notRead: [] });
    const { notRead } = checkSameMeaning(holding, deaf(/A\.scale = Vector3\(4, .*, 6\)/));
    expect(notRead).toEqual(missed);
  });
});

describe('agreement by luck', () => {
  it('a word one target does not know is found, though both show one size', () => {
    const { verdict, differences, notRead } = checkSameMeaning(one('mesh: "sphere" size: 1'));
    expect([verdict, differences]).toEqual(['different', []]);
    expect(notRead).toEqual([{ thing: 'A', word: 'size', target: 'godot' }]);
  });

  it.each<[MeaningTarget, string, RegExp, string]>([
    ['webgpu', 'mesh: "cube" position: [1, 2, 0]', /(const AModel = .*1,2,)[^,]*,1\]/, '$10,1]'],
    [
      'godot',
      'mesh: "cube" position: [1, 2, 0]',
      /(A\.position = Vector3\(1(?:\.25)?, 2(?:\.25)?, ).*/,
      '$10)',
    ],
    ['godot', 'mesh: "cube" scale: [1, 1, 1]', /(A\.scale = Vector3\(1, ).*?,/, '$11,'],
  ])('%s: one number of %s is not followed', (target, words, from, to) => {
    const compilers: MeaningCompilers = {
      ...REAL,
      [target]: (scene) => REAL[target](scene).replace(from, to),
    };
    const { verdict, differences, notRead } = checkSameMeaning(one(words), compilers);
    expect([verdict, differences.length]).toEqual(['different', 0]);
    expect(notRead).toEqual([{ thing: 'A', word: words.split(' ')[2].slice(0, -1), target }]);
  });

  it('one part of a colour is not followed', () => {
    const compilers: MeaningCompilers = {
      ...REAL,
      godot: (scene) => REAL.godot(scene).replace(/(html\("#....)../, (_, kept) => `${kept}33`),
    };
    const { differences, notRead } = checkSameMeaning(
      one('mesh: "cube" material: { color: "#112233" }'),
      compilers
    );
    expect(differences).toEqual([]);
    expect(notRead).toEqual([{ thing: 'A', word: 'material.color', target: 'godot' }]);
  });

  it('the scene is left as it was between the changes', () => {
    const seen: string[] = [];
    checkSameMeaning(one('mesh: "cube" position: [1, 2, 3] material: { roughness: 0.75 }'), {
      ...REAL,
      godot: (scene) => {
        seen.push(JSON.stringify(scene.objects[0].properties.map(({ value }) => value)));
        return REAL.godot(scene);
      },
    });
    expect(seen).toEqual([
      '["cube",[1,2,3],{"roughness":0.75}]',
      '["sphere",[1,2,3],{"roughness":0.75}]',
      '["cube",[0.75,2,3],{"roughness":0.75}]',
      '["cube",[1,2.25,3],{"roughness":0.75}]',
      '["cube",[1,2,3.25],{"roughness":0.75}]',
      '["cube",[1,2,3],{"roughness":0.5}]',
    ]);
  });
});

describe('a scene that is not still is refused', () => {
  const still = 'object "A" { mesh: "cube" }';
  it.each<[string, string, RegExp]>([
    ['a click', one('mesh: "cube" on_click: { x = 1 }'), /keptHandlers|on_click/],
    ['a trait', 'composition "S" { object "A" @grabbable { mesh: "cube" } }', /"traits"/],
    ['a state', `composition "S" { state { n: 0 } ${still} }`, /"state"/],
    ['a state of a thing', one('mesh: "cube" state { n: 0 }'), /"state"/],
    [
      'logic',
      `composition "S" { ${still} logic { on_start() { x = 1 } } }`,
      /"logic"|"eventHandlers"/,
    ],
    ['a timeline', `composition "S" { ${still} timeline "T" { autoplay: true } }`, /"timelines"/],
    ['a light', `composition "S" { ${still} light "L" { type: "point" } }`, /"lights"/],
    ['an environment', `composition "S" { environment { skybox: "x" } ${still} }`, /"environment"/],
    [
      'a kind',
      'composition "S" { template "K" { mesh: "cube" } object "A" using "K" { } }',
      /"templates"/,
    ],
    ['a group', `composition "S" { spatial_group "G" { ${still} } }`, /"spatialGroups"/],
    [
      'a child that moves',
      'composition "S" { object "A" { mesh: "cube" object "B" @grabbable { mesh: "cube" } } }',
      /"B" has "traits"/,
    ],
    [
      'a word it does not know',
      one('mesh: "cube" opacity: 0.5'),
      /"opacity", which this check does not know/,
    ],
    [
      'a material word it does not know',
      one('mesh: "cube" material: { emissive: "#ffffff" }'),
      /"material\.emissive"/,
    ],
    ['a named material', one('mesh: "cube" material: "glass"'), /"material"/],
    ['a shape it does not know', one('mesh: "dodecahedron"'), /not one of cube/],
    ['a named colour', one('mesh: "cube" material: { color: "blue" }'), /not a colour such as/],
    ['a short colour', one('mesh: "cube" material: { color: "#f00" }'), /not a colour such as/],
    ['no size at all', one('mesh: "cube" scale: 0'), /all above 0/],
    ['a place of two numbers', one('mesh: "cube" position: [1, 2]'), /not three numbers/],
    ['a place that is worked out', one('mesh: "cube" position: state.p'), /not three numbers/],
    ['too rough', one('mesh: "cube" material: { roughness: 2 }'), /from 0 to 1/],
    ['one name for two', `composition "S" { ${still} ${still} }`, /two things are called "A"/],
    ['one word twice', one('mesh: "cube" mesh: "sphere"'), /says "mesh" twice/],
    [
      'steps that the parser left out',
      `composition "S" { ${still} on(A, "click") { x = = 1 } }`,
      /^The steps of this "on" are skipped/,
    ],
    ['nothing', 'composition "S" { }', /nothing in it/],
    ['a file that does not read', 'composition "S" { object { } }', /./],
  ])('%s', (_, source, reason) => {
    const never = () => {
      throw new Error('it was compiled');
    };
    const report = checkSameMeaning(source, { webgpu: never, godot: never });
    expect(report.verdict).toBe('refused');
    expect(report.reasons.join('\n')).toMatch(reason);
    expect(report.says[0]).toMatch(/^Not compared: /);
  });
});

/** What is left of what the check found on the day it was made. A cure turns a line red. */
describe('where the two part today', () => {
  it('a size of a thing that is no box and no plane', () => {
    const { verdict, says } = checkSameMeaning(one('mesh: "sphere" size: 2'));
    expect([verdict, ...says]).toEqual([
      'different',
      'The size of "A" differs. WebGPU: 2, 2, 2. Godot: 1, 1, 1.',
      'Godot does not follow "size" of "A".',
    ]);
  });
});

describe('the readers', () => {
  it('Godot turns about Z, then X, then Y, and a thing goes with the one it stands in', () => {
    const node = (v: string, more: string, into: string) =>
      `var ${v} = MeshInstance3D.new()\n${v}.mesh = BoxMesh.new()\n${v}.name = "${v}"\n${more}\n${into}.add_child(${v})\n`;
    const reading = readGodot(
      node(
        'A',
        'A.rotation_degrees = Vector3(90, 90, 0)\nA.scale = Vector3(1, 2, 1)\nA.position = Vector3(5, 0, 0)',
        'self'
      ) +
        node('B', 'B.position = Vector3(0, 1, 0)', 'A') +
        node('C', 'C.rotation_degrees = Vector3(0, 0, 90)', 'self') +
        node('D', 'D.rotation_degrees = Vector3(0, 90, 90)', 'self')
    );
    const flat = (name: string) => {
      const { axes, middle } = reading.get(name)!.placed;
      return [...axes, middle].map((v) => v.map((n) => Math.round(n * 1e6) / 1e6 + 0));
    };
    expect(flat('A')).toEqual([
      [0, 0, -1],
      [2, 0, 0],
      [0, -1, 0],
      [5, 0, 0],
    ]);
    expect(flat('B')).toEqual([
      [0, 0, -1],
      [2, 0, 0],
      [0, -1, 0],
      [7, 0, 0],
    ]);
    expect(flat('C')).toEqual([
      [0, 1, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, 0],
    ]);
    expect(flat('D')).toEqual([
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 0],
    ]);
  });

  it.each(['cube', 'sphere', 'cylinder', 'cone', 'plane', 'torus', 'capsule'])(
    'the size of a WebGPU %s is that of the points its own helper makes',
    (mesh) => {
      let output = '';
      checkSameMeaning(one(`mesh: "${mesh}"`), {
        ...REAL,
        webgpu: (scene) => (output ||= REAL.webgpu(scene)),
      });
      const helpers = output.match(/^function generate\w+Vertices[\s\S]*?^\}/gm)!.join('\n');
      const made = /const AVertices = (.*);/.exec(output)![1];
      const points: number[] = [...new Function(`${helpers}\nreturn ${made}`)()];
      const { placed } = readWebGPU(output).get('A')!;
      for (const i of [0, 1, 2]) {
        const side = points.filter((_, at) => at % 6 === i);
        expect(Math.max(...side) - Math.min(...side)).toBeCloseTo(placed.axes[i][i], 1);
      }
    }
  );
});

/** Two targets that share the code which reads a scene could not drift apart in it. */
it('the two compilers share nothing that reads a shape, a place, a size or a look', () => {
  const compilers = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const imports = (file: string) =>
    [
      ...readFileSync(resolve(compilers, file), 'utf8').matchAll(
        /^(?:import|\}).*? from '([^']+)';/gm
      ),
    ].map(([, from]) => from);
  const godot = new Set(imports('GodotCompiler.ts'));
  const shared = imports('WebGPUCompiler.ts').filter((from) => godot.has(from));
  // The base class (names in quotes, access), the types, and blocks that a still scene can not have.
  expect(shared.sort()).toEqual([
    '../parser/HoloCompositionTypes',
    './CompilerBase',
    './DomainBlockCompilerMixin',
    '@holoscript/core-types/ans',
  ]);
  for (const reader of ['facts', 'read-godot', 'read-webgpu']) {
    expect(imports(`same-meaning/${reader}.ts`).filter((from) => from !== './facts')).toEqual([]);
  }
});

describe('a plane and a turn', () => {
  const NUMBERS = [0.5, 1, 3];
  const SCALES = NUMBERS.flatMap((x) =>
    NUMBERS.flatMap((y) => NUMBERS.map((z) => `[${x}, ${y}, ${z}]`))
  );
  it.each(['', 'rotation: [0, 0, 0]', 'rotation: [-90, 0, 0]', 'rotation: [20, 30, 40]'])(
    'are the same however the plane is sized, %s',
    (turn) => {
      const planes = SCALES.map(
        (scale, i) => `object "P${i}" { mesh: "plane" scale: ${scale} ${turn} }`
      );
      const report = checkSameMeaning(
        `composition "S" { ${planes.join(' ')} object "Q" { mesh: "plane" ${turn} } }`
      );
      expect(report.says).toEqual(['WebGPU and Godot show all 28 things alike.']);
    }
  );

  it.each<[string, string, MeaningTarget, string | RegExp, string]>([
    ['stands in Godot', 'scale: [2, 0.5, 1]', 'godot', /\n.*orientation = .*/, ''],
    [
      'stands in WebGPU',
      'scale: [2, 0.5, 1]',
      'webgpu',
      'Vertices = generateStandingPlaneVertices(1.0, 1.0)',
      'Vertices = generatePlaneVertices(1.0, 1.0)',
    ],
    [
      'lies in WebGPU',
      'scale: [3, 1, 3]',
      'webgpu',
      'Vertices = generatePlaneVertices(1.0, 1.0)',
      'Vertices = generateStandingPlaneVertices(1.0, 1.0)',
    ],
    [
      'turns in this order in Godot',
      'scale: [3, 1, 3] rotation: [20, 30, 40]',
      'godot',
      /\n.*rotation_order.*/,
      '',
    ],
  ])('is found out when it no longer %s', (_, words, target, from, to) => {
    expect(facts(one(`mesh: "plane" ${words}`), spoiled(target, from, to))[0]).toBe('different');
  });
});
