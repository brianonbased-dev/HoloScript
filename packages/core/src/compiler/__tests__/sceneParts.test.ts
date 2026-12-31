/**
 * A part keeps its own size, and `scale_parts: true` gives it that of the thing it is in
 * (docs/guides/objects.md, "Parts"). Where things are is measured in exportsAgree.test.ts and in
 * same-meaning.test.ts. Here is what those do not see: what is written for engines we can not run,
 * and what moves.
 */
import { describe, expect, it, vi } from 'vitest';
import { AnimationMixer, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { GLTFPipeline } from '../GLTFPipeline';
import { GodotCompiler } from '../GodotCompiler';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { holderName, sizeToTakeBack } from '../SceneParts';
import { UnityCompiler } from '../UnityCompiler';
import { USDPhysicsCompiler } from '../USDPhysicsCompiler';
import { USDZExportCompiler } from '../USDZExportCompiler';
import { VisionOSCompiler } from '../VisionOSCompiler';

vi.mock('../identity/AgentRBAC', async (original) => ({
  ...(await original<object>()),
  getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
}));

const scene = (body: string): HoloComposition => {
  const { ast, errors } = parseHolo(`composition "S" { ${body} }`);
  expect(errors).toEqual([]);
  return ast as HoloComposition;
};
const PART = 'object "Clock" { geometry: "sphere" position: [0, 1, 0] scale: 0.5 }';
const tower = (words: string, part = PART) =>
  scene(`object "Tower" { geometry: "cube" ${words} ${part} }`);

describe('the size that is taken back', () => {
  it.each([
    [2, undefined, [2, 2, 2]],
    [[1, 2, 3], false, [1, 2, 3]],
    [[1, 2, 3], 'yes', [1, 2, 3]],
    [[1, 2, 3], true, undefined],
    [1, undefined, undefined],
    [undefined, undefined, undefined],
    [[0, 2, 'big'], undefined, [1, 2, 1]],
  ])('%j, scale_parts: %j', (size, word, own) => {
    expect(sizeToTakeBack(size, word)).toEqual(own);
  });

  it('is on a holder whose name no part has', () => {
    expect(holderName([{ name: 'Clock' }])).toBe('Parts');
    expect(holderName([{ name: 'Parts' }, { name: 'Parts_' }])).toBe('Parts__');
  });
});

describe('Unity', () => {
  const unity = (words: string) => new UnityCompiler().compile(tower(words), '');

  it('has the parts in a holder that takes the size back', () => {
    for (const words of ['scale: [1, 2, 4]', 'size: [1, 2, 4]']) {
      const output = unity(words);
      expect(output).toContain('TowerParts.transform.SetParent(TowerGO.transform, false);');
      expect(output).toContain(
        'TowerParts.transform.localScale = new Vector3(1f / 1f, 1f / 2f, 1f / 4f);'
      );
      expect(output).toContain('ClockGO.transform.SetParent(TowerParts.transform, false);');
    }
  });

  it.each(['', 'scale: 1', 'scale: [1, 2, 4] scale_parts: true'])(
    'needs none with "%s"',
    (words) => {
      expect(unity(words)).not.toContain('TowerParts');
      expect(unity(words)).toContain('ClockGO.transform.SetParent(TowerGO.transform, false);');
    }
  );

  it('puts nothing in another thing where it stood in the world', () => {
    const output = unity('scale: 2 rotation: [0, 90, 0]');
    expect(output.match(/SetParent\(/g)!.length).toBe(
      output.match(/SetParent\(.*, false\)/g)!.length
    );
  });
});

describe('Godot', () => {
  const godot = (words: string, shape = 'cube') =>
    new GodotCompiler().compile(
      scene(`object "Tower" { geometry: "${shape}" ${words} ${PART} }`),
      ''
    );

  it('has the parts in a holder that takes the size back', () => {
    const output = godot('scale: [1, 2, 4]');
    expect(output).toContain('Tower_parts.scale = Vector3(1.0 / 1, 1.0 / 2, 1.0 / 4)');
    expect(output).toContain('Tower.add_child(Tower_parts)');
    expect(output).toContain('Tower_parts.add_child(Clock)');
    expect(godot('scale: [1, 2, 4] scale_parts: true')).toContain('Tower.add_child(Clock)');
  });

  it('keeps the ends of a capsule round, for its size reaches no part', () => {
    const output = godot('scale: [1, 2, 1]', 'capsule');
    expect(output).toContain('Tower.mesh.height = 2');
    expect(output).not.toContain('Tower.scale');
    expect(output).not.toContain('Tower_parts');
  });
});

it('Vision Pro has the parts in a holder that takes the size back', () => {
  const vision = (words: string) => new VisionOSCompiler().compile(tower(words), '');
  const output = vision('scale: [1, 2, 4]');
  expect(output).toContain('TowerParts.scale = SIMD3<Float>(1.0 / 1, 1.0 / 2, 1.0 / 4)');
  expect(output).toContain('Tower.addChild(TowerParts)');
  expect(output).toContain('TowerParts.addChild(Clock)');
  expect(vision('scale: [1, 2, 4] scale_parts: true')).toContain('Tower.addChild(Clock)');
});

it('USD for robots has the size on the shape, where its collision is, and none on the body', () => {
  const usd = (words: string) => new USDPhysicsCompiler().compile(tower(words), '');
  const [before, after] = usd('scale: [1, 2, 4] @physics').split('def Cube "Geometry"');
  expect(before.slice(before.indexOf('def Xform "Tower"'))).not.toContain('xformOp:scale');
  expect(after.slice(0, after.indexOf('def '))).toContain('xformOp:scale = (1, 2, 4)');
  const [shared] = usd('scale: [1, 2, 4] scale_parts: true').split('def Cube "Geometry"');
  expect(shared).toContain('xformOp:scale = (1, 2, 4)');
});

it('USD for Apple gives the holder a name of its own', () => {
  const words = 'scale: 2';
  const part = 'object "Parts" { geometry: "sphere" }';
  const zip = Buffer.from(new USDZExportCompiler().compile(tower(words, part)), 'base64');
  expect(zip.toString('latin1')).toMatch(
    /def Xform "Parts_"\s*\{\s*float3 xformOp:scale = \(0\.5, 0\.5, 0\.5\)[^]*def Xform "Parts"/
  );
});

describe('an animation makes a thing grow', () => {
  const GROW = 'animation "g" { property: "scale" from: 2 to: 4 duration: 2 loop: infinite }';
  const seen = async (words: string) => {
    const file = new GLTFPipeline({ format: 'glb' }).compile(
      tower(`scale: 2 ${GROW} ${words}`),
      ''
    );
    const { buffer, byteOffset, byteLength } = file.binary!;
    const glb = buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer;
    const { scene: all, animations } = await new GLTFLoader().parseAsync(glb, '');
    const mixer = new AnimationMixer(all);
    mixer.clipAction(animations[0]).play();
    return [0, 1].map((time) => {
      mixer.setTime(time);
      all.updateMatrixWorld(true);
      const clock = all.getObjectByName('Clock')!;
      const at = clock.getWorldPosition(new Vector3()).y;
      return [at, clock.getWorldScale(new Vector3()).y * (animations.length && 1)];
    });
  };

  it('and its parts grow as much', async () => {
    const [[at, size], [later, larger]] = await seen('');
    expect(at).toBeCloseTo(1, 5);
    expect(later).toBeCloseTo(1.5, 2);
    expect(larger / size).toBeCloseTo(1.5, 2);
  });

  it('and its parts have its size, when they are to', async () => {
    const [[at, size], [later, larger]] = await seen('scale_parts: true');
    expect(at).toBeCloseTo(2, 5);
    expect(later).toBeCloseTo(3, 2);
    expect(larger / size).toBeCloseTo(1.5, 2);
  });
});

describe('Studio', () => {
  /** How high a thing is put that stands on the clock of the tower. */
  const above = (words: string) => {
    const root = new SceneIRCompiler({}).compileComposition(
      scene(`object "Tower" { geometry: "cube" scale: [1, 4, 1] ${words} ${PART} }
        object "Bird" { geometry: "cube" on_top_of: "Clock" }`)
    );
    return (root.children!.find(({ id }) => id === 'Bird')!.props.position as number[])[1];
  };

  it('stands a thing on a part where that is', () => {
    expect(above('')).toBeCloseTo(1 + 0.25 + 0.5, 5);
    expect(above('scale_parts: true')).toBeCloseTo(4 + 1 + 0.5, 5);
  });
});
